// The few rules the drive core mirrors because the web game keeps them inline (waterfront/main.js
// manualInput and tireHeight). When main.js changes one, this fails: update visionos/core/drive-core.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { MANUAL } from '../core/drive-core.mjs';

const main = readFileSync(new URL('../../waterfront/main.js', import.meta.url), 'utf8');
const manual = main.slice(main.indexOf('function manualInput(pad)'), main.indexOf('function step()', main.indexOf('function manualInput(pad)')));

test('the controller mapping is still main.js manualInput', () => {
  assert.ok(manual.length > 200, 'main.js manualInput found');
  const dz = MANUAL.stickDeadZone;
  assert.ok(manual.includes(`Math.abs(axis) > ${dz} ? (Math.sign(axis) * (Math.abs(axis) - ${dz})) / ${1 - dz} : 0`), 'stick dead zone');
  assert.ok(manual.includes('[PAD.a, PAD.b, 5, 6, 7].some((i) => pad.buttons[i]?.value > 0.05)'), 'the controller drives once A, B, RB, LT or RT is pressed');
  // (pad-buttons.mjs: RT gas and LT brake, the brake winning; B off the gas brakes as it drifts; A the boost; B or RB the drift)
  assert.ok(manual.includes("const pads=Math.min(padPedals(pad), -padDriftBrake(pad, { quiet: padInMenu, gas: pad?.buttons?.[PAD.rt]?.value ?? 0, speed: car.speed }) || 1), pedalTarget=reverse ? -1 : Number(foot('w','arrowup') || (race.nos().firing && pads>=0));"), 'pedals: the triggers, and B off the gas');
  assert.ok(manual.includes('throttle: pedalTarget ? keyPedal : pads,'), 'the keys, else the pads');
  assert.ok(manual.includes("boost: foot('shift') || padBoost(pad, { quiet: padInMenu }),"), 'A boosts');
  assert.ok(manual.includes("brake: foot(' ') ? 1 : padDrift(pad, { quiet: padInMenu }),"), 'B or RB drifts');
  assert.ok(main.includes(`const drifting = !trialHeld && (touchDriving ? touch.has('drift') : foot(' ') || padDrift(pad, { quiet: padInMenu }) > ${String(MANUAL.handbrakeOn).replace(/^0/, '')});`), 'the drift is held past half the button');
  const core = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(core.includes('const pads = Math.min(padPedals(P), -padDriftBrake(P, { gas: finite(pad.rt), speed: car.speed }) || 1);'), 'the core reads the pads so');
  assert.ok(core.includes('return advance(handInput(false, false, pads, wheel, 0, padDrift(P), padBoost(P), padDrift(P) > MANUAL.handbrakeOn), null);'), 'and drives with them');
});

test('the digital pedals and steering are still main.js manualInput', () => {
  assert.ok(manual.includes('keySteer = keyboardSteering(keySteer, keyTurn, car.speed, DT, RACE_KEYS);'), 'the race\'s key rates');
  assert.ok(manual.includes(`keyPedal+=Math.sign(pedalTarget-keyPedal)*Math.min(Math.abs(pedalTarget-keyPedal),DT*(pedalTarget<0 && car.speed>1 ? RACE_KEYS.brakeRamp : ${MANUAL.pedalRate}));`), 'pedal ramp, the brake key quicker');
  assert.ok(manual.includes('if(keyPedal*pedalTarget<0 || pedalTarget===0)keyPedal=0;'), 'pedal reset');
  assert.ok(manual.includes(`const easedSteer=keySteer*(${String(MANUAL.easeBase).replace(/^0/, '')}+${String(MANUAL.easeGain).replace(/^0/, '')}*Math.abs(keySteer));`), 'eased steering');
  const core = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(core.includes('keyPedal += Math.sign(pedalTarget - keyPedal) * Math.min(Math.abs(pedalTarget - keyPedal), DT * (pedalTarget < 0 && car.speed > 1 ? RACE_KEYS.brakeRamp : MANUAL.pedalRate));'), 'the core ramps so');
  assert.ok(core.includes('const pedalTarget = reverse ? -1 : Number(gas || (streetBoost.meter().firing && pads >= 0));'), 'a burst holds the gas unless the brake is down');
});

test('the tyre contact on the street is still main.js tireHeight', () => {
  assert.ok(main.includes('return shore === null ? curbs.contact(x, z) || streetcars.contact(x, z) || highwayMedian(x, z) || surface.height(x, z)'), 'kerb, the boarding island, the Great Highway\'s median, then the surface');
  assert.ok(main.includes('const highwayMedian = medianContact();'), 'the median as the game makes it');
  const core = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(core.includes('return shore === null ? kerbContact(x, z) || (rails ? islandContact(rails, x, z) : 0) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, kerbContact(x, z)) : shore.h;'), 'the core\'s tyres the same');
  // (main.js: an outing's own road, a stage of the story the headset has none of, is PAVED; elsewhere the same sample)
  assert.ok(main.includes('roadFeel = deck ? PAVED : surface.sample(car, suspension, curbs.contact);'));
  assert.ok(main.includes("const limits = carLimits(car, suspension, roadFeel.wheels, wetness, { manual: mode === 'driver' && !handlingDoor,"));
  assert.ok(main.includes('suspension = collisionJolt(suspension, before, advanced, contacts, DT);'));
});

test('Ride Along\'s driver still hands the car its own gas and service brake, and assisted driving passes them on', () => {
  // (main.js steps the car with tourInput's own { throttle, brake, steer } in tour mode, not by hand)
  assert.ok(main.includes(": mode === 'tour' ? tourInput(navigation, car, pos, stop, cruise, lane)\n"), 'tour mode steps the car with the driver\'s own input');
  const journey = readFileSync(new URL('../../waterfront/journey.mjs', import.meta.url), 'utf8');
  assert.ok(journey.includes('brake: speedLimit === 0 ? 1 : clamp((velocity - speedLimit) * 0.32, 0, 1),'), 'the driver holds the brake at its stop');
  const core = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(core.includes('if (pace > 0) return { tour: true, throttle: drive.throttle, steer: drive.steer, brake: drive.brake };'), 'the driver\'s input as it is');
  assert.ok(main.includes("carLimits(car, suspension, roadFeel.wheels, wetness, { manual: mode === 'driver' && !handlingDoor, tour: mode === 'tour' && !handlingDoor,"));
  assert.ok(core.includes('manual: !tour && !atDoor, tour: tour && !atDoor, handbrake: drifting, nos: byHand.nos, tune,'), 'and not the tyres of a car driven by hand, nor of one held at its door');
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
  // (race/field-race.mjs: the player's own car's driver, tune.mjs PLAYER_DRIVE, at 60 m/s unless a trainer sets the pace)
  assert.ok(field.includes("raceAutopilot(route, car, pos, { ...PLAYER_DRIVE, cruise: typeof cruise === 'function' ? cruise({ t, car, pos }) : cruise, drift: true, boost,"), 'race/field-race.mjs test driver');
  assert.ok(field.includes(`street = null, cruise = ${TEST_DRIVER.cruise}, honest = false }) {`), 'its cruise');
  const { PLAYER_DRIVE } = await import('../../waterfront/race/tune.mjs');
  assert.deepEqual(TEST_DRIVER, { ...PLAYER_DRIVE, cruise: TEST_DRIVER.cruise });
  assert.ok(field.includes('{ throttle: 0, steer: 0, brake: .6, drift: false, boost: false }'), 'after the line the test driver brakes at .6');
});

test('the race around the car step is still main.js', () => {
  // (stillFor: a car handed over standing, held until the player drives: act.hold, the Hawk Hill ride's "Back to the city",
  // and the calm ride's end with a trainer connected. The headset has neither that ride nor a trainer, so it never holds)
  assert.ok(main.includes(': trialHeld || race.brakesHeld() || multiplayer?.held() || hopHeld || curtain.closed || missions()?.holds?.() || stillFor(manual) ? {throttle:0,steer:manual.steer,brake:1,actions:0}'), 'the count holds the brakes');
  assert.ok(main.includes('hold: (on = true) => { heldStill = Boolean(on); },') && main.includes('if (fare?.calm && fare.phase === \'complete\' && !fare.heldAfter) { fare.heldAfter = true; if (trainer.connected()) heldStill = true; }'), 'held only by act.hold and the calm ride with a trainer');
  assert.ok(main.includes('tune: race.drive(tuneNow(), input, car, DT) ?? byHand.tune, legsTop: trainer.legsTop() });'), 'the race tune goes into the car step, else the street NOS');
  const core = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(core.includes('const tune = (race ? race.tune(input, car) : null) ?? byHand.tune;'), 'the core the same');
});

test('the race HUD\'s words are still waterfront/race/index.js', async () => {
  const { HUD_WORDS } = await import('../core/race-session.mjs');
  const index = read('waterfront/race/index.js');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  assert.ok(index.includes(`{ key: 'player', name: '${HUD_WORDS.you}', colour: '${HUD_WORDS.youColour}',`), 'the player\'s row');
  assert.ok(index.includes(`text: state.openingRun ? (settled.rewardCents ? '${HUD_WORDS.earned}' : e.how !== 'line' ? '${HUD_WORDS.unfinished}' : !openingPays ? '${HUD_WORDS.finished}'`), 'the banner at the line');
  assert.ok(index.includes(`: '${HUD_WORDS.leading}', behind ? '▼ ' + behind.name + ' ' + sec(behind, rows[me]) : ''].filter(Boolean).join(' · '));`), 'the gap line');
  assert.ok(index.includes(`[ahead ? '▲ ' + ahead.name + ' ' + sec(ahead, rows[me])`), 'the car ahead');
  assert.ok(index.includes("const sec = (a, b) => Math.abs((a.gapS ?? 0) - (b.gapS ?? 0)).toFixed(1) + '\\u00a0s';"), 'gaps in seconds');
  assert.ok(index.includes("setText('race-place', me >= 0 ? ordinal(me + 1) + ' of ' + rows.length : '—');"), 'the place');
  // (a course of more than one lap says the lap first, long-races.mjs lapOf: the headset's courses have one lap)
  assert.ok(index.includes("setText('race-clock', (lap ? 'Lap ' + lap + '/' + course.laps + ' · ' : '') + raceClock(seconds) + ' · ' + distanceText(Math.max(0, finish - you.best)));"), 'the clock');
  assert.ok(index.includes("const gapS = i === 0 ? null : c.at !== null && lead.at !== null ? c.at - lead.at : Math.max(0, (lead.best - c.best) / v);"), 'a row\'s gap');
  assert.ok(index.includes(`const ticks = Math.round((${HUD_WORDS.caption[0]} + text.length * 0.045) * HZ);`), 'how long a caption stays');
  assert.equal(HUD_WORDS.caption[1], .045);
  assert.ok(index.includes(`t.type === 'gold' ? '${HUD_WORDS.gold}' : cellLine(units)`), 'a cell taken');
  // (the comeback, issue 853: a blue cell's worth grows with how far the player trails the field's leader; the core
  // reckons the lead over its whole field, Dax among it, as no car is ever loose there)
  inOrder(index, [
    'let leadBest = daxDriving() ? dax.progress.best : -Infinity;',
    'for (const it of others) if (!loose.has(it.key)) leadBest = Math.max(leadBest, it.d.progress.best);',
    'const behindM = Number.isFinite(leadBest) ? leadBest - you.best : 0;',
    'for (const t of pk.taken) {',
    "const units = t.type === 'gold' ? t.units : Math.max(t.units, catchUpUnits(behindM));",
  ], 'race/index.js, the comeback');
  inOrder(read('visionos/core/race-session.mjs'), [
    'for (const it of rivals) leadBest = Math.max(leadBest, it.d.progress.best);',
    'const behindM = Number.isFinite(leadBest) ? leadBest - you.best : 0;',
    "const units = c.type === 'gold' || harness ? c.units : Math.max(c.units, catchUpUnits(behindM));",
    "events.push({ type: 'cell', cell: c.id, kind: c.type, units, ...pay('cell', c.type === 'gold' ? HUD_WORDS.gold : cellLine(units)) });",
  ], 'core/race-session.mjs, the comeback');
  // (and none in the game's headless race, which the core's harness races beside: field-race.mjs takes a cell at its own units)
  assert.ok(read('waterfront/race/field-race.mjs').includes("if (c.who === 'player') rc = { ...rc, boost: gainBoost(rc.boost, c.units, c.type === 'gold' ? 'gold' : 'cell') };"));
  // (the opening race has little to read: its bottles flash, and only the last stretch is said)
  assert.ok(index.includes("function pay(kind, text, level) { if (course.opening && kind !== 'stretch') boostHud.flash(); else boostHud.pay(kind === 'stretch' ? 'move' : kind, text, level); }"), 'the opening race flashes');
  assert.ok(index.includes(`if (!lastStretch && finish - you.best < 400) { lastStretch = true; pay('stretch', '${HUD_WORDS.stretch}'); }`), 'the last stretch');
  assert.ok(index.includes(`if (state.phase === 'racing' && wrongWay(you)) return '${HUD_WORDS.wrongWay}';`), 'the wrong way');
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
  assert.ok(index.includes('const b = shownBoost(meterNow()), driven = tuneOn || streetOn;'), 'bursts are the boost meter\'s own count');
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

test('the race as drawn is still the web game\'s: rival cars and their tiers, the NOS bottle and the finish gate', async () => {
  const { RIVAL_VIEW, CELL_VIEW, GATE_VIEW } = await import('../tools/export-scene.mjs');
  const game = read('waterfront/race/field-game.js');
  assert.ok(game.includes(`export const DARK_GLASS = Object.freeze({ color: '${RIVAL_VIEW.darkGlass.color}', opacity: .92 });`), 'dark glass with no seated driver');
  assert.equal(RIVAL_VIEW.darkGlass.opacity, .92);
  // (the taxi sedan is drawn as the game's own hard-top taxi: field-game.js hands its id to main.js's
  // rivalView, which loads vehicle.js's cab with no open top, cab.glb; capture-game-cabs.mjs runs it)
  assert.ok(game.includes("const viewModel = (id) => (['riptide-spider', 'longshore-roadster', 'taxi-sedan'].includes(id) ? id : streetVehicles.find((m) => m.id === id) ?? 'taxi-sedan');"), 'the taxi sedan goes to rivalView as itself');
  assert.ok(game.includes("c.loading = Promise.resolve(TIERED.has(entry.model) ? createTieredView(scene, entry.model, vehicleSurface) : rivalView(viewModel(entry.model))).then(async (v) => {"));
  const main = read('waterfront/main.js'), vehicle = read('waterfront/vehicle.js');
  assert.ok(main.includes("rivalView: (m) => (typeof m === 'string' ? loadCab(m !== 'taxi-sedan', m === 'taxi-sedan' ? null : m) : createFamilyRideView(scene, m, vehicleSurface))"), 'a hard top for the taxi sedan');
  assert.ok(vehicle.includes("const url = ride?.url ?? (convertible ? openCabUrl : cabUrl);") && vehicle.includes("import cabUrl from './assets/cab/cab.glb?url';"), 'the hard top is cab.glb');
  assert.ok(game.includes("v.setPaint?.(entry.paint);") && vehicle.includes('setPaint(color) { for (const material of paints) material.color.set(color); },'), 'the driver\'s colour on the paint alone');
  assert.equal(RIVAL_VIEW.model({ key: 'race:moss', model: 'taxi-sedan' }), 'visionos/FogCityVision/Resources/RaceArt/hardtop-cab.glb');
  // (Dax, the field's first, is race/index.js's to draw, not the field's: the others are field.slice(1);
  // its createView is main.js loadCab(true, 'riptide-spider'), the sports ride, in DAX_PAINT, his own
  // body seated in its cabin by the takeover while he races, the ride's own driver hidden)
  const index = read('waterfront/race/index.js');
  assert.ok(index.includes('others = solo ? field : field.slice(1);'), 'Dax is not one of the field\'s views');
  assert.ok(main.includes("createView: () => loadCab(true, 'riptide-spider').then(view => {"), 'his car is the Riptide Spider ride');
  assert.equal(RIVAL_VIEW.model({ key: 'race:dax', model: 'riptide-spider' }), 'visionos/FogCityVision/Resources/RaceArt/riptide-spider-ride.glb');
  assert.equal(RIVAL_VIEW.model({ key: 'race:juno', model: 'compact-hatch' }), 'public/models/waterfront-fleet/compact-hatch.glb');
  assert.ok(index.includes('v.setPaint(DAX_PAINT);') && index.includes('if (dax) takeover?.seat(record, v.cabin);'), 'in his paint, his body at the wheel');
  assert.ok(index.includes("const newRecord = () => ({ id: 'race:dax', occupied: true, seed: 64, body: DAX_FILE, tint: 3, paint: DAX_PAINT, model: RIPTIDE,"), 'his own body');
  assert.ok(index.includes('view.occupants?.update(dt, { driverSeated: false, steer: 0 });'), 'the ride\'s own driver hidden');
  assert.ok(index.includes('tag.visible = !trailerQuiet && d > 9 && d < 70;') && index.includes('tag.position.set(pose.x, pose.y + 2.05, pose.z);'), 'his tag stands and shows as the field\'s');
  assert.ok(read('waterfront/taxi-lighting/sign.js').includes('polygonOffset: true,') && RIVAL_VIEW.numbers.lift > 0 && RIVAL_VIEW.numbers.lift < .005, 'the fleet numbers stand off the paint a little where the game offsets their depth');
  assert.ok(game.includes("if (o.material.name === 'paint') { o.material = fleetPaint(o.material); paints.push(o.material); }"), 'the paint material takes the driver\'s colour');
  assert.ok(game.includes("if (!cabin && /glass/.test(o.material.name))"), 'glass by material name');
  // (a tiered rival's model by its distance from the camera on the ground, none past `hide`: the scene
  // carries FIELD_VIEW's numbers, and the kit and the app read them as fieldTier and frame() do)
  assert.ok(game.includes("export const fieldTier = (d, V = FIELD_VIEW) => (d < V.nearTier ? 'near' : d < V.midTier ? 'mid' : 'far');"));
  assert.ok(game.includes('const d = viewer ? Math.hypot(viewer.x - p.x, viewer.z - p.z) : 0;') && game.includes('const on = d < FIELD_VIEW.hide;') && game.includes('c.view.setTier?.(d);'));
  assert.ok(game.includes("for (const k of ['near', 'mid', 'far']) {") && game.includes('const tiers = await vehicleFamilyTiers(id);'));
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SceneData.swift'), app = read('visionos/FogCityVision/Sources/DriveSession.swift');
  assert.ok(kit.includes('public func tier(distance d: Double) -> Int { d < nearTier ? 0 : d < midTier ? 1 : 2 }') && kit.includes('public func shows(distance d: Double) -> Bool { d < hide }'));
  assert.ok(app.includes('let d = hypot(pose[.x] - eye.x, pose[.z] - eye.z)') && app.includes('place(racing[i], pose, dt: running ? dt : 0, eye: e, lamps: i < out.rivalLamps.count ? out.rivalLamps[i] : nil)'));
  // (a rival's name tag: shown between tagFrom and tagTo m of the camera, over the car by the lift the
  // capture reads from this line; the kit and the app as frame() does it)
  assert.ok(game.includes('c.tag.visible = Boolean(c.view || c.grid.visible) && !quiet && d > FIELD_VIEW.tagFrom && d < FIELD_VIEW.tagTo;'));
  assert.ok(kit.includes('public func shows(distance d: Double) -> Bool { d > from && d < to }'));
  assert.ok(app.includes('if on { tag.position = SIMD3(Float(pose[.x]), Float(pose[.y] + tags.lift), Float(pose[.z])) }') && app.includes('e.components.set(BillboardComponent())'));
  // (the drivers: a civilian seated within FIELD_VIEW.far, standing down past far * 1.25, in a car
  // with a cabin, the body civilianFile of the record's seed, in the view's sprung body; a cab view
  // brings its own driver; the kit and the app as frame() does it)
  assert.ok(game.includes('if (d < FIELD_VIEW.far && !c.seated) { takeover.seat(c.record, c.view.cabin); takeover.stage(c.record, c.view); c.seated = true; }'));
  assert.ok(game.includes('else if (d > FIELD_VIEW.far * 1.25 && c.seated) { takeover.unstage(c.record); takeover.unseat(c.record); c.seated = false; c.shadowOff = false; }'));
  assert.ok(game.includes('record: { id: key, occupied: true, seed: 101 + [...key].reduce((a, ch) => a + ch.charCodeAt(0), 0), state: { x: 0, y: 0, z: 0, heading: 0 }, dax: true } };'));
  assert.ok(game.includes('const roots = {}, paints = [], cabin = FIELD_CABINS[id] ?? null;') && game.includes('if (c.view.cabin && takeover) {'));
  const seat = read('waterfront/driver-takeover/index.js');
  assert.ok(seat.includes("const file = typeof v.body === 'string' && v.body ? v.body : civilianFile(v.seed);") && seat.includes('fig.staged = view; view.body.add(fig.occ.group);'));
  assert.ok(vehicle.includes('const occupants = createOccupants({ assetRoot: CITY_ASSET_ROOT, renderer, cabin, headTop: ride?.headTop, still: await still });') && vehicle.includes('body.add(occupants.group);'), 'a cab view seats its own driver');
  assert.ok(kit.includes('public func seated(distance d: Double, was: Bool) -> Bool { was ? !(d > standDown) : d < seat }'));
  assert.ok(app.includes('car.seated = view.seated(distance: d, was: car.seated)'));
  const cells = read('waterfront/race/pickups-view.js');
  assert.ok(cells.includes(`const HOVER = .9;`) && CELL_VIEW.hover === .9, 'the bottle\'s height over the road');
  assert.ok(cells.includes(`const BOB = .05;`) && CELL_VIEW.bob === .05, 'its float');
  assert.ok(cells.includes('const SPIN = Object.freeze({ boost: .75, gold: 1.05 });') && CELL_VIEW.spin.boost === .75 && CELL_VIEW.spin.gold === 1.05, 'its turn');
  // (update(): the float and turn, the fly-up of a taken cell and the pop of one that comes back, RaceCellView)
  const C = CELL_VIEW, n = (v) => String(v).replace(/^0\./, '.');
  assert.ok(cells.includes(`const FLY = ${n(C.fly)}; // s of the collect effect`) && cells.includes(`const POP = ${n(C.pop)}; // s of the respawn pop`), 'the fly-up and the pop last as long');
  assert.ok(cells.includes(`const spin = seconds * spinRate + cell.id * ${n(C.spinPhase)};`), 'each cell turns in its own phase');
  assert.ok(cells.includes(`if (t < FLY) { const f = t / FLY; place(entry, i, true, spin + f * ${n(C.flySpin)}, f * ${n(C.flyLift)}, (1 + ${n(C.flySwell)} * f) * (1 - f * f)); }`), 'the fly-up');
  assert.ok(cells.includes(`scale = f < ${n(C.popTurn)} ? f / ${n(C.popTurn)} * ${n(C.popPeak)} : ${n(C.popPeak)} - ${n(+(C.popPeak - 1).toFixed(2))} * (f - ${n(C.popTurn)}) / ${n(+(1 - C.popTurn).toFixed(2))};`), 'the pop');
  assert.ok(cells.includes(`place(entry, i, true, spin, Math.sin(seconds * ${n(C.bobRate)} + cell.id) * BOB, scale);`), 'the float');
  assert.ok(cells.includes("const t = gone.has(cell.id) ? gone.get(cell.id) + dt : FLY;") && cells.includes('if (gone.has(cell.id)) { gone.delete(cell.id); back.set(cell.id, 0); }')
    && cells.includes('if (t >= POP) back.delete(cell.id); else back.set(cell.id, t);'), 'a taken cell flies from its take, and pops from its return');
  assert.ok(cells.includes('collected(id) { gone.set(id, 0); },') && index.includes('pickupsView.collected(t.id);'), 'the race tells the view of each cell taken');
  assert.ok(index.includes("const ACTIVE = ['grid', 'countdown', 'racing', 'banner', 'result'];") && index.includes("raceVisible = ACTIVE.includes(state.phase) && state.phase !== 'result';")
    && index.includes('pickupsView.update(dt, raceVisible && !trailerQuiet, (id) => pickups.ready[id] <= state.tick);'), 'the cells are shown from the grid to the banner');
  // (the far cue's shader, RaceCellView's Glow: the beam's fade, the ring's pulse, the core over the sky)
  const { CELL_GLOW } = await import('../tools/export-scene.mjs');
  const K = CELL_GLOW;
  assert.ok(cells.includes('vGlow = smoothstep(uNear, uFar, length(mvPosition.xyz));'), 'the beam fades by its distance from the camera');
  assert.ok(cells.includes(`vGlow = (${n(K.pulseBase)} + ${n(K.pulseSwing)} * sin(uTime * uPulse + w.x * ${n(K.pulseX)} + w.z * ${n(K.pulseZ)})) * uRing;`), 'the ring pulses');
  assert.ok(cells.includes(`if (vKind > 1.5) { float ca = min(1.0, ga) * uCore; gl_FragColor = vec4(clamp(gl_FragColor.rgb * ${n(K.coreShade)} + ${n(K.coreLift)}, 0.0, 1.0) * ca, ca); }`)
    && cells.includes('else gl_FragColor = vec4(gl_FragColor.rgb * ga, 0.0);'), 'the core is laid over the sky, the beam and the ring add their light');
  assert.ok(cells.includes('mvPosition = modelViewMatrix * vec4(inst[3].xyz + vec3(0.0, transformed.y * length(inst[1].xyz), 0.0), 1.0);')
    && cells.includes('mvPosition.x += transformed.x * length(inst[0].xyz);'), 'the beam stands upright at the cell and turns to the camera');
  assert.ok(cells.includes("uniforms = { uTime: { value: 0 }, uNear: { value: GLOW.near }, uFar: { value: GLOW.far }, uPulse: { value: GLOW.pulse }, uRing: { value: GLOW.ringGain } };")
    && cells.includes('uniforms.uTime.value = seconds;'), 'the cue runs on the view\'s clock');
  const bottlesApp = read('visionos/FogCityVision/Sources/RaceBottles.swift');
  assert.ok(bottlesApp.includes('let visible = phase == .countdown || phase == .racing || phase == .banner'), 'the app shows the cells in the phases the frame names of the game\'s');
  const G = GATE_VIEW;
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

test('the floating arrows are still placed, drawn and worded as waterfront/race/waypoints-view.js does', async () => {
  const { HUD_WORDS } = await import('../core/race-session.mjs');
  const { ARROW_VIEW } = await import('../tools/export-scene.mjs');
  const view = read('waterfront/race/waypoints-view.js'), index = read('waterfront/race/index.js');
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const fields = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveFields.swift');
  const panels = read('visionos/FogCityVision/Sources/Panels.swift');
  // Only the boards and the gates are drawn: they float, with nothing under them.
  assert.ok(view.includes('for (const mesh of [boardMesh, gateMesh]) {'), 'two things drawn, no posts');
  assert.ok(view.includes('const unlit = (map, opacity = 1) => new T.MeshBasicMaterial({ map, transparent: true, opacity, side: T.DoubleSide, forceSinglePass: true, toneMapped: false, fog: false, depthWrite: false });'), 'unlit, both sides, blended');
  // Where a quad stands and the way it faces: three's plane (its face along +z) turned pi - heading about +y; a left turn's board is mirrored.
  assert.ok(view.includes('q.setFromAxisAngle(up, -b.heading + Math.PI);') && view.includes('q.setFromAxisAngle(up, -g.heading + Math.PI);'), 'the turn of a board and of a gate');
  assert.ok(view.includes('p.set(b.x, b.ground + b.y, b.z); sc.set(b.side > 0 ? 1 : -1, 1, 1);'), 'a board\'s place and its mirror');
  assert.ok(view.includes('p.set(g.x, ground(g.x, g.z) + G.y, g.z); sc.set(1, 1, 1);'), 'a gate\'s place');
  assert.ok(session.includes('entity.position = SIMD3(Float(place.x), Float(place.y), Float(place.z))'), 'the app stands its quads on the same centres');
  assert.ok(session.includes('entity.orientation = simd_quatf(angle: Float(Double.pi - place.heading), axis: SIMD3(0, 1, 0))'), 'and turns them the same way');
  // A board the eye comes near shrinks away.
  assert.ok(view.includes('const [lo, hi] = WAYPOINTS.near;') && view.includes('const k = d >= hi ? 1 : d <= lo ? 0 : (d - lo) / (hi - lo);'), 'the shrink rule');
  assert.ok(view.includes('sc.set((b.side > 0 ? 1 : -1) * k, k, k);') && view.includes('boardMesh.setMatrixAt(i, k < .02 ? m.makeScale(0, 0, 0) : m.compose(p, q, sc));'), 'a shrunk board');
  assert.ok(fields.includes('if distance >= near[1] { return 1 }') && fields.includes('if distance <= near[0] { return 0 }') && fields.includes('return (distance - near[0]) / (near[1] - near[0])'), 'the app\'s shrink rule');
  assert.ok(session.includes('let shown = k >= 0.02') && session.includes('board.entity.scale = SIMD3(board.side * k, k, k)'), 'the app\'s shrunk board');
  // The gates: the next one bright, the ones after it dim, the passed ones gone; shown from the count to the line.
  assert.ok(view.includes('const n = gates.findIndex((g) => g.s > sl);'), 'the next gate');
  assert.ok(view.includes('if (i < n || n < 0) gateMesh.setMatrixAt(i, m.makeScale(0, 0, 0));'), 'passed gates go');
  const later = String(ARROW_VIEW.later).replace(/^0/, '');
  assert.ok(view.includes(`gateMesh.setColorAt(i, i === n ? col.setRGB(1, 1, 1) : col.setRGB(${later}, ${later}, ${later}));`), 'the later gates\' level');
  assert.ok(session.includes('gate.next.isEnabled = on && i == next') && session.includes('gate.later.isEnabled = on && next >= 0 && i > next'), 'the app\'s bright and dim gates');
  assert.ok(index.includes("waypoints.update(dt, { racing: !trailerQuiet && (state.phase === 'racing' || state.phase === 'countdown'), s: you.best, best: you.best, car: rendered,"), 'shown from the count to the line, by the counted metre');
  assert.ok(index.includes('speed: rendered ? Math.hypot(rendered.speed ?? 0, rendered.lateral ?? 0) : 0 });'), 'the pace the warning reads');
  // The HUD: the turn line, its brake wording, its arrow's lean, and the way back to the course.
  assert.ok(view.includes('const w = turnWarning(lapCorners, sl, car?.speed < 0 ? -speed : speed, WAYPOINTS, warning);'), 'the warning');
  assert.ok(view.includes("const label = w.brake ? 'Brake · ' + w.distance : w.text;"), 'the brake wording');
  assert.equal(HUD_WORDS.brake('60 m'), 'Brake · 60 m');
  assert.ok(view.includes(`const angle = Math.max(-${HUD_WORDS.lean}, Math.min(${HUD_WORDS.lean}, w.angle)) * 180 / Math.PI;`), 'the arrow\'s lean');
  assert.ok(view.includes('const b = car ? backToCourse(route, car, best) : null;'), 'the way back');
  assert.ok(view.includes('<span>Back to the course · ${distanceText(b.dist)}</span>'), 'its wording, in feet or miles (units.mjs)');
  assert.ok(view.includes("import { distanceText } from '../units.mjs';") || view.includes("distanceText } from '../units.mjs';"));
  assert.equal(HUD_WORDS.back(29.6), 'Back to the course · 100 ft');
  // (the game's arrow points up and turns clockwise by the angle: so does the app's)
  assert.ok(view.includes('<path d="M12 2 L20 12 L15 12 L15 22 L9 22 L9 12 L4 12 Z" fill="currentColor"/>') && view.includes('transform:rotate(${angle.toFixed(0)}deg)">${ARROW}</span>') && view.includes('transform:rotate(${(b.bearing * 180 / Math.PI).toFixed(0)}deg)">${ARROW}</span>'));
  assert.ok(panels.includes('Image(systemName: "arrow.up").rotationEffect(.radians(turn.angle))') && panels.includes('Image(systemName: "arrow.up").rotationEffect(.radians(back.bearing))'));
});

// ---------- the game on a thread of its own ----------
// DriveRunner ticks the game on its own thread and the display draws between the last two ticks'
// poses (DrivePose.between). That is the web game's own drawing only while the game mixes as it
// does today: the cab's whole pose (driving-pose.mjs drivingPose), and of a rival where it is, the
// way it points and its speed (race/rival-driver.mjs daxPoseAt), the rest the later tick's.
test('between two ticks the game still mixes the cab and the rivals as the display does', async () => {
  const pose = read('waterfront/driving-pose.mjs'), driver = read('waterfront/race/rival-driver.mjs'), index = read('waterfront/race/index.js');
  assert.ok(pose.includes('const mix = (a, b) => a + (b - a) * alpha;') && pose.includes('const car = { ...after };'), 'a straight mix over the later tick');
  assert.ok(pose.includes("for (const key of ['x', 'y', 'z', 'speed', 'lateral', 'steer', 'pitch', 'roll'])"), 'what of the car is mixed');
  assert.ok(pose.includes('car.heading = before.heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha;'), 'the heading the short way round');
  assert.ok(pose.includes('const turnMix = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * alpha;')
    && pose.includes('offset: mix(previousSprings.offset, springs.offset),') && pose.includes('pitch: turnMix(previousSprings.pitch, springs.pitch),')
    && pose.includes('roll: turnMix(previousSprings.roll, springs.roll),') && pose.includes('wheels: springs.wheels.map((height, i) => mix(previousSprings.wheels[i], height) + (under?.[i] ?? 0)),'), 'the springs');
  // (on the game's vehicle surface: a car at rest set to the ground's grade, each wheel laid on the road where it bends under
  // the car, a deck's car level on it, and never drawn deeper in the road than a tyre gives: the core's drawSurface)
  const placing = read('waterfront/vehicle-ground.mjs'), core = read('visionos/core/drive-core.mjs'), vehicle = read('waterfront/vehicle.js');
  assert.ok(pose.includes('const under = surface && !springs.tumble && after.grounded !== false ? roadLeft(car, surface) : null;'));
  assert.ok(main.includes('rendered = drivingPose(previousCar, car, previousSprings, suspension, accumulator / DT, vehicleSurface);'));
  assert.ok(main.includes("    ground: (x, z) => ground(x, z),\n    plane: c => sampleGround(world, c.x, c.z, c.heading, c.y),\n  };"));
  assert.ok(vehicle.includes('const pose = placeVehicle(chassis, body, c, susp, landingPlane ? null : vehicleSurface, .205 - crossingDrop);'));
  assert.ok(placing.includes('if (!surface?.ground || !p.springs || surface.deckAt(c.x, c.z) != null) return;') && placing.includes('chassis.position.y += sunkIn(chassis, body, p.springs, surface.ground, p.y - c.y);'));
  assert.ok(core.includes('const p = drivingPose(previousCar, car, previousSuspension, suspension, a, drawSurface);') && core.includes('const p = vehiclePose(c, springs, drawSurface, lift);'));
  assert.ok(core.includes('if (drawSurface && s && !s.turn && drawSurface.deckAt(c.x, c.z) == null) p.y += sunkIn(...placedMatrices(c, p, s), s, drawSurface.ground, p.y - c.y);'));
  assert.ok(driver.includes('return { ...b, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, heading: a.heading + wrap(b.heading - a.heading) * t,')
    && driver.includes('speed: a.speed + (b.speed - a.speed) * t };'), 'a rival: where it is, the way it points, its speed');
  assert.ok(index.includes('pose: daxPoseAt(it.d, alpha), susp: it.d.susp,'), 'and its springs are the later tick\'s');
  const session = read('visionos/core/race-session.mjs');
  assert.ok(session.includes('rivalPose: (i, alpha = 1) => ({ car: daxPoseAt(rivals[i].d, alpha), springs: rivals[i].d.susp }),'));
  // The app's side of it.
  const fields = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveFields.swift');
  const runner = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveRunner.swift');
  assert.ok(fields.includes('case .x, .y, .z, .speed:') && fields.includes('case .grounded, .tumble:') && fields.includes('guard mix == .cab else { break }'), 'DrivePose.between');
  assert.ok(runner.includes('shown.pose = DrivePose.between(a.step.pose, b.step.pose, t)') && runner.includes('DrivePose.between($0, $1, t, mix: .rival)'), 'DriveRunner draws with it');
});

test('a pose mixed from two ticks\' poses is the game\'s own drawing at 90 Hz', async () => {
  const { createDriveCore, POSE_FIELDS } = await import('../core/drive-core.mjs');
  const { SLICE_FILE } = await import('../tools/export-slice.mjs');
  const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const DT = 1 / 60, HZ = 90, W = POSE_FIELDS.length;
  // DrivePose.between (DriveFields.swift), written out again: RunnerTests holds the Swift itself to the game on the Mac.
  const short = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  const LATER = new Set(['grounded', 'tumble']), TURNS = new Set(['heading', 'springPitch', 'springRoll']), RIVAL = new Set(['x', 'y', 'z', 'heading', 'speed']);
  const between = (a, b, t, rival = false) => a.map((v, i) => {
    const f = POSE_FIELDS[i % W];
    if (LATER.has(f) || (rival && !RIVAL.has(f))) return b[i];
    return TURNS.has(f) ? v + short(v, b[i]) * t : v + (b[i] - v) * t;
  });
  // The game's way (its mix at the frame's place between the ticks, its body filter at the frame's
  // dt) beside the thread's way (each tick's own pose, mixed on the display).
  const game = createDriveCore(json), ticks = createDriveCore(json);
  for (const core of [game, ticks]) core.startRace({ rivals: 3, seed: 7 });
  let acc = 0, before = ticks.renderPacked(1, DT), after = before, rivalsBefore = ticks.rivalsPacked(1), rivalsAfter = rivalsBefore;
  const sprung = [], laid = [];
  let worst = 0, worstRival = 0, rivalSpeed = 0, fastest = 0, flips = 0, worstLaid = 0;
  const GROUNDED = POSE_FIELDS.indexOf('grounded'), TUMBLE = POSE_FIELDS.indexOf('tumble');
  for (let frame = 0; frame < 25 * HZ; frame++) {
    acc += 1 / HZ;
    const steps = Math.floor(acc / DT);
    acc -= steps * DT;
    for (let i = 0; i < steps; i++) {
      game.stepRaceDriver({ boost: true });
      ticks.stepRaceDriver({ boost: true });
      before = after; after = ticks.renderPacked(1, DT);
      rivalsBefore = rivalsAfter; rivalsAfter = ticks.rivalsPacked(1);
    }
    const alpha = acc / DT;
    const drawn = game.renderPacked(alpha, 1 / HZ), mixed = between(before, after, alpha);
    // (the game lays the drawn car on its vehicle surface at the frame's own place: roadLeft bends each wheel to the road
    // under it, sunkIn keeps the body out of it, and neither while the later tick has left the ground. A mix of the two
    // ticks' laid poses comes within millimetres of that, except on the frames whose two ticks disagree on the ground,
    // where the game's drawing jumps for one tick and the mix eases across it)
    const flip = before[GROUNDED] !== after[GROUNDED] || before[TUMBLE] !== after[TUMBLE];
    if (flip) flips++;
    POSE_FIELDS.forEach((f, i) => {
      const apart = Math.abs(drawn[i] - mixed[i]);
      if (f.startsWith('spring')) { if (!flip) sprung.push(apart); }
      else if (f === 'y' || f.startsWith('wheel')) { if (!flip) { laid.push(apart); worstLaid = Math.max(worstLaid, apart); } }
      else worst = Math.max(worst, apart);
    });
    const theirs = game.rivalsPacked(alpha), mine = between(rivalsBefore, rivalsAfter, alpha, true);
    assert.equal(theirs.length, 3 * W);
    // (a rival's speed: its race car step's launch, the first ticks after Go, sets the speed it starts the tick from after the
    // last tick's pose was taken, and the game mixes from that; it turns only the wheels)
    theirs.forEach((v, i) => { if (POSE_FIELDS[i % W] === 'speed') rivalSpeed = Math.max(rivalSpeed, Math.abs(v - mine[i])); else worstRival = Math.max(worstRival, Math.abs(v - mine[i])); });
    fastest = Math.max(fastest, drawn[POSE_FIELDS.indexOf('speed')]);
  }
  assert.ok(fastest > 20, `the race was run: ${fastest.toFixed(1)} m/s`);
  assert.ok(worst < 1e-9, `the cab's place, heading, speed and steering to the last digits: ${worst}`);
  laid.sort((a, b) => a - b);
  assert.ok(worstLaid < .012, `its height and wheels as laid on the road within 12 mm: ${worstLaid}`);
  assert.ok(laid[Math.floor(laid.length * .99)] < .006, `and 6 mm on 99 frames of 100: ${laid[Math.floor(laid.length * .99)]}`);
  assert.ok(flips <= 6, `few frames between a grounded tick and one off the ground: ${flips}`);
  assert.ok(worstRival < 1e-9, `every rival to the last digits: ${worstRival}`);
  assert.ok(rivalSpeed < 1, `and its wheels' speed within 1 m/s: ${rivalSpeed}`);
  // (the sprung body's filter runs once a tick instead of once a frame: millimetres)
  sprung.sort((a, b) => a - b);
  assert.ok(sprung[Math.floor(sprung.length * .99)] < .003, `the sprung body within 3 mm on 99 frames of 100: ${sprung[Math.floor(sprung.length * .99)]}`);
  assert.ok(sprung[sprung.length >> 1] < .0005, `and half a millimetre on most: ${sprung[sprung.length >> 1]}`);
});

// ---------- the drawn ground and road ----------
// export-scene.mjs lays the city's ground and road ribbons on the ground the car drives as the game
// does when a tile loads. The game's own drape function is called; its conform is browser code
// (waterfront/city.js prepareTile), so the exporter repeats what it does: these are its lines.
test('the drawn ground and road are still laid on the driven ground as city.js and tile-streamer.ts do', async () => {
  const { DRAPE_SAME_M, DRAPE_KEEP } = await import('../tools/export-scene.mjs');
  const city = read('waterfront/city.js');
  assert.ok(city.includes('const isSurface = (m) => m === shared.ground || m === shared.road || m === shared.roadUv || m === shared.freewayUv;'), 'the ground, the roads and the freeways are conformed');
  assert.ok(city.includes('const delta = terrain.deltaAt(x, z);'), 'each vertex by the lattice delta under it');
  assert.ok(city.includes('const drop = groundRoad ? crossingRibbonDrop(x, z, y + delta, terrain.height) : 0;'), 'the Third St crossing drop (off this drive)');
  assert.ok(city.includes('return delta + drop + (groundRoad ? lombardRibbonDrop(x, z) : 0) + (pavement ? deckLift(x, z, terrain.height) : 0);'), 'Lombard\'s crooked block, and the bridge deck lift (off this drive): nothing else');
  assert.ok(read('visionos/tools/export-scene.mjs').includes("const d = deltaAt(pos[i], pos[i + 2]) + (layer === 'roads' ? lombardRibbonDrop(pos[i], pos[i + 2]) : 0);"), 'the exporter lowers Lombard\'s ribbons too');
  const terrain = read('waterfront/city/terrain.js');
  assert.ok(terrain.includes('this.height = (x, z) => this.terrainAt(x, z) + this.deltaAt(x, z);'), 'the drawn ground is the tile lattice plus its delta');
  assert.ok(terrain.includes('return d && inField(d, x, z) ? heightOnField(d, x, z) : 0;'), 'the delta read with the ground\'s own triangle split');
  const streamer = read('src/render/tile-streamer.ts');
  assert.ok(streamer.includes('if (mats.length && mats.every(m => { const layer = tileLayer(m.name, mesh.name); return layer === "road" || layer === "freeway"; })) {'), 'road and freeway ribbons are draped');
  assert.ok(streamer.includes('const draped = yield* drapeSteps(geo, mesh.matrixWorld, this.pavementFields(rec, geo, mesh.matrixWorld));'), 'by pavement-drape.ts on the tile\'s lattices');
  assert.ok(read('src/render/pavement-drape.ts').includes('const steps = drapeSteps(geometry, matrixWorld, fields);'), 'drapePavement is drapeSteps run through');
  const drape = read('src/render/pavement-drape.ts');
  assert.ok(drape.includes(`const HEIGHT_EPS = ${String(DRAPE_SAME_M).replace(/^0/, '')};`), 'a piece the drape moves less than this is the flat triangle');
  assert.ok(DRAPE_KEEP.nearM >= 100 && DRAPE_KEEP.clearM > 0 && DRAPE_KEEP.clearM < 0.15, 'far ribbons are cut before they reach the ground (the baked road floats 0.15 m)');
  // the ground on the water plane is dropped as the streamer builds the tile, before city.js conforms it
  // (onReady: prepareTile), so the exporter drops it with the same function before its own conform
  const ground = ['else if (layer === "ground") {', 'dropWaterTriangles(geo, mesh.matrixWorld);'].map((line) => streamer.indexOf(line));
  assert.ok(ground[0] > 0 && ground[1] > ground[0], `tile-streamer.ts: the ground layer's water triangles (${ground})`);
  assert.ok(streamer.includes('export function dropWaterTriangles(geo: THREE.BufferGeometry, matrixWorld: THREE.Matrix4, waterY = 0.02): number {'));
  assert.ok(city.includes('readySteps: prepareTile,') && streamer.indexOf('yield* this.opts.readySteps(rec.group);') > streamer.indexOf('dropWaterTriangles(geo, mesh.matrixWorld);'), 'city.js conforms in its ready steps, after the streamer built the tile');
  const tool = read('visionos/tools/export-scene.mjs');
  const mine = ['const dropped = dropWaterTriangles(geo, NO_MOVE);', "const d = deltaAt(pos[i], pos[i + 2]) + (layer === 'roads' ? lombardRibbonDrop(pos[i], pos[i + 2]) : 0);"].map((line) => tool.indexOf(line));
  assert.ok(mine[0] > 0 && mine[1] > mine[0], `export-scene.mjs: the water dropped before the conform (${mine})`);

  // the two local terms left out are nowhere near the drive
  const { crossingBlend } = await import('../../waterfront/soma-streets/crossing.mjs');
  const { deckLift } = await import('../../waterfront/crossings/streets.mjs');
  const { createDriveCore } = await import('../core/drive-core.mjs');
  const { SLICE_FILE } = await import('../tools/export-slice.mjs');
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const core = createDriveCore(slice);
  for (let s = slice.drive.from; s <= slice.drive.to; s += 5) {
    const p = core.route.at(s, 0);
    for (const [dx, dz] of [[0, 0], [300, 0], [-300, 0], [0, 300], [0, -300]]) {
      assert.equal(crossingBlend(p.x + dx, p.z + dz), 0, `the Third St crossing is within 300 m of route metre ${s}`);
      assert.equal(deckLift(p.x + dx, p.z + dz, () => -1e6), 0, `the Third St bridge deck is within 300 m of route metre ${s}`);
    }
  }
});

test('what the cab strikes is still heard as street-audio.js and voices.js play it', async () => {
  const { CONTACT_VOICE, CONTACT_CLIPS } = await import('../core/drive-core.mjs');
  // (main.js hands the tick's cars, springs, contacts and obstacles to the street audio, after the jolt)
  assert.ok(main.includes('streetAudio?.contact(before, car, previousSuspension, suspension, contacts, obstacles, streetViewer);'), 'main.js: the contact call');
  assert.ok(main.indexOf('suspension = collisionJolt(suspension, before, advanced, contacts, DT);') < main.indexOf('streetAudio?.contact(before, car, previousSuspension,'), 'with the springs after the collision jolt');
  const street = read('waterfront/street-audio.js');
  assert.ok(street.includes('const { events, scrape } = impacts.update({ before, car, prevSusp, susp, contacts, obstacles, viewer, inCar });'), 'street-audio.js: the tracker\'s tick');
  assert.ok(street.includes('for (const event of events) voices.hit(event, ctx.currentTime, { inCar });'), 'every event to the voices');
  assert.ok(street.includes('voices.scrape(scrape, ctx.currentTime, { inCar });'), 'and the scrape');
  assert.ok(street.includes("inCar = cameraMode === 'bonnet';"), 'inside the cab is the bonnet view');
  // (the game's clips come from its one sound bank, sound-bank.mjs, the separate files only for an old offline cache: the
  // same recordings, which the capture takes from public/audio/<clip>.mp3)
  assert.ok(street.includes('const { clips: sounds, ready } = soundBank(ctx);') && street.includes("for (const id of ['door-close', 'horn','step-1','step-2','step-3','step-4', ...KERB_CLIPS, ...CRASH_CLIPS]) {"), 'the clips the game loads');
  assert.ok(street.includes("fetch(CITY_ASSET_ROOT + 'audio/' + id + '.mp3')"), 'from audio/<clip>.mp3');
  assert.equal(CONTACT_CLIPS.length, 15, 'the twelve kerb, crash and scrape recordings and the bank\'s landing, cone and splash');
  // (voices.js: a voice's level, its pan, the plan it plays and each clip's gain over that level)
  const voices = read('waterfront/contact-effects/voices.js');
  const gains = Object.entries(CONTACT_VOICE.kindGain).map(([kind, gain]) => `${kind}: ${gain}`).join(', ');
  assert.ok(voices.includes(`const KIND_GAIN = { ${gains} };`), 'each kind\'s level');
  assert.ok(voices.includes(`level.gain.value = clamp01(event.gain ?? event.level) * (KIND_GAIN[event.kind] ?? ${CONTACT_VOICE.otherGain});`), 'the voice\'s level');
  assert.ok(voices.includes(`panner.pan.value = (event.pan ?? 0) * (inCar ? ${CONTACT_VOICE.inCarPan} : 1);`), 'the pan inside the cab');
  assert.ok(voices.includes('if (!RECIPES[event.kind] || !(event.gain ?? event.level)) return null;'), 'a silent event starts nothing');
  // (a cone, a splash or a hard landing plays its own recording from the sound bank with kerb-sounds.mjs jumpThud under it,
  // else the kerb or crash plan: the core's directPlan, below, carries it)
  assert.ok(voices.includes(': samples ? kerbPlan(event, strikes) ?? crashPlan(event, strikes) : null;') && voices.includes("const direct = event.kind === 'cone' || event.kind === 'splash' ||"), 'the kerb plan, else the crash plan');
  assert.ok(voices.includes('if (plan) strikes++;'), 'a strike counted for each plan');
  assert.ok(voices.includes(`tools.sample(when + l.delay, samples.get(l.clip), l.gain / Math.max(${CONTACT_VOICE.minLevel}, level.gain.value / (KIND_GAIN[event.kind] ?? ${CONTACT_VOICE.otherGain})), l.rate);`), 'a clip\'s gain over the voice\'s level');
  assert.ok(voices.includes("const loop = underbodyLoop(state), buffer = loop && samples?.get('underbody-scrape');"), 'the floor\'s recorded loop');
  // (and the core calls them the same way)
  const core = read('visionos/core/drive-core.mjs');
  assert.ok(core.includes('impacts.update({ before, car, prevSusp: previousSuspension, susp: suspension, contacts, obstacles, viewer: null, inCar: true });'));
  assert.ok(core.includes('const plan = directPlan(event) ?? kerbPlan(event, strikes) ?? crashPlan(event, strikes);'));
  // (since the sound bank, a light thing going over, the splash and a hard landing play the bank's own
  // recordings, a real jump's thud under a landing: the core's directPlan mirrors these lines)
  const { DIRECT_SOUND, DIRECT_CLIPS, directPlan } = await import('../core/drive-core.mjs');
  assert.ok(voices.includes(`const direct = event.kind === 'cone' || event.kind === 'splash' ||\n      (event.kind === 'landing' && event.level >= .6);`), 'voices.js: which strikes play the bank\'s own recording');
  assert.ok(voices.includes('const plan = direct && samples?.has(event.kind)\n      ? { layers: [{ clip: event.kind, gain: event.gain ?? event.level, rate: 1.06 - .12 * event.level, delay: 0 }, ...jumpThud(event)], synth: .12 }\n      : samples ? kerbPlan(event, strikes) ?? crashPlan(event, strikes) : null;'), 'voices.js: the recording at the strike\'s gain, a harder one lower, the jump\'s thud under it');
  assert.ok(voices.includes('if (plan) strikes++;'));
  assert.deepEqual({ ...DIRECT_SOUND, kinds: [...DIRECT_SOUND.kinds] }, { kinds: ['cone', 'splash'], landing: 0.6, rate: 1.06, fall: 0.12, synth: 0.12 });
  assert.deepEqual([...DIRECT_CLIPS], ['landing', ...DIRECT_SOUND.kinds]);
  assert.deepEqual(directPlan({ kind: 'landing', level: 0.5 }), null, 'a soft landing is a tyre\'s drop (kerbPlan)');
  // (and the game's bank has each of them: street-audio.js hands the bank's clips to the voices as `samples`)
  const bank = JSON.parse(read('waterfront/sound-bank.json'));
  for (const clip of DIRECT_CLIPS) assert.ok(Array.isArray(bank.clips[clip]), `the sound bank has its ${clip}`);
  const streetAudio = read('waterfront/street-audio.js');
  assert.ok(streetAudio.includes('const { clips: sounds, ready } = soundBank(ctx);') && streetAudio.includes('voices = createImpactVoices(ctx, bus, { samples: sounds });'));
  assert.ok(streetAudio.includes("waterBurst() { if(audible()) voices.hit({kind:'splash',level:.76,speed:12},ctx.currentTime,{inCar}); },"), 'the splash the core hears is the water burst\'s');
  assert.ok(core.includes('scrapeLoop = underbodyLoop(heard.scrape);'));
  // (the recipe voices.js plays for a light thing going over before the bank has loaded, and under
  // its recording after: its sound steps with the strike's speed as the core's CONTACT_SYNTH says)
  const { CONTACT_SYNTH, SYNTH_CLIPS } = await import('../core/drive-core.mjs');
  const { CRASH_SOUND } = await import('../../waterfront/contact-effects/crash-sounds.mjs');
  const { IMPACT_KINDS, bodyKind } = await import('../../waterfront/contact-effects/impacts.mjs');
  assert.deepEqual(IMPACT_KINDS.filter((kind) => !(kind in CRASH_SOUND.kinds) && kind !== 'curb' && kind !== 'landing'), [CONTACT_SYNTH.kind], 'only a cone has no crash or kerb plan');
  assert.equal(bodyKind(25), CONTACT_SYNTH.kind, 'a 25 kg street sign is one');
  const cone = voices.slice(voices.indexOf('  cone(k, t, e) {'), voices.indexOf('  curb(k, t, e, inCar) {'));
  assert.ok(cone.includes(`const s = clamp01(e.speed / ${CONTACT_SYNTH.speed});`), 'the recipe hears the speed up to 12 m/s');
  assert.ok(cone.includes(`k.grains(t, 2 + Math.round(${CONTACT_SYNTH.steps} * s), 0.45, 850, 2600, 3, 0.012, 0.32, 0.11);`), 'in four steps of skitter grains');
  assert.ok(cone.includes('k.noise(t, \'bandpass\', 420 + 60 * s, 6, 0.06, 0.8);'), 'and a band that rises a little with it');
  assert.equal(SYNTH_CLIPS.length, CONTACT_SYNTH.steps + 1);
  assert.deepEqual([0, 1.4, 1.6, 4.4, 4.6, 7.4, 7.6, 10.4, 10.6, 12, 30].map(CONTACT_SYNTH.step), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4]);
  assert.ok(voices.includes('export function createImpactVoices(ctx, bus, { maxVoices = 10, makeup = 2.2, samples = null } = {}) {'), 'the capture renders it with the master at 1');
});

test('the credits are still laid out and wired as the game\'s menu does it (waterfront/credits)', async () => {
  // (the map notice the menu always shows, which visionos/tools/credits.mjs words the same way)
  const index = read('waterfront/credits/index.js');
  assert.ok(index.includes('const entry = GAME_CREDITS[0].entries[0];'), 'the notice is the list\'s first entry');
  assert.ok(index.includes("a.href = entry.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = entry.who;"), 'its name is the link');
  assert.ok(index.includes("osm.append(doc.createTextNode('Map data '), a, doc.createTextNode(' (ODbL)'));"), 'worded "Map data … (ODbL)"');
  assert.ok(index.includes("import radioCredits from '../assets/radio/credits.html?url&no-inline';"), 'the Bay FM page');
  assert.ok(index.includes('const panel = renderGameCredits(doc, GAME_CREDITS, { radio: radioCredits });'), 'handed to the renderer as "radio"');
  const tool = read('visionos/tools/credits.mjs');
  assert.ok(tool.includes("const mapNotice = tidy([{ text: 'Map data ' }, { text: osm.who, url: osm.url }, { text: ' (ODbL)' }]);"));
  assert.ok(tool.includes('const osm = GAME_CREDITS[0].entries[0];'));
  // (the renderer is the game's own; the exporter reads what it builds: a summary, then a heading,
  // an optional note and a list for each group, a "more" link as a list item holding one link)
  const render = read('waterfront/credits/render.mjs');
  assert.ok(render.includes("const summary = doc.createElement('summary'); summary.textContent = 'Credits';"));
  assert.ok(render.includes("const title = doc.createElement('h3'); title.textContent = group.title;"));
  assert.ok(render.includes("if (note) { const p = doc.createElement('p'); p.className = 'fc-credit-note'; p.textContent = note; root.append(p); }"));
  assert.ok(render.includes('item.append(link(hrefs[more.href] || more.href, more.label));'));
  assert.ok(tool.includes("import { renderGameCredits } from '../../waterfront/credits/render.mjs';"), 'the exporter runs the game\'s renderer');
  // (and the app shows what the slice carries, not a list of its own)
  const launcher = read('visionos/FogCityVision/Sources/LauncherView.swift');
  assert.ok(launcher.includes('Text(Credits.attributed(credits.mapNotice))') && launcher.includes('ForEach(Array(credits.sections.enumerated()), id: \\.offset)'));
  assert.ok(read('visionos/FogCityVision/Sources/AppModel.swift').includes('credits = slice?.credits'));
});

test('a knocked prop is still built alone, kept and tipped over as src/render/street-detail.ts does it', async () => {
  // The scenery capture asks the game's own knock-over which drawn pieces are each prop's
  // (visionos/tools/capture-scenery.mjs pageDetailLayer and pageProps), and the app tips a prop as
  // the game does (FogCityDriveKit PropFall). Both lean on these lines of the game's layer.
  const layer = read('src/render/street-detail.ts');
  // (the layer is reached as city.js steps it, every frame)
  assert.ok(read('waterfront/city.js').includes('if(detail){detail.stepFallen(step,x,z);'), 'city.js steps the fallen props each frame');
  assert.ok(layer.includes('stepFallen(dt: number, x: number, z: number): void {'));
  // (one prop, by its id and place, built alone about its foot; false when the layer has no such prop)
  assert.ok(layer.includes('topple(prop: { id: string; x: number; z: number }, dx: number, dz: number): boolean {'));
  assert.ok(layer.includes('if (!tree && !corner && !curb && !stop && !signal) return false;'));
  assert.ok(layer.includes('const owner = signal ? new FurnitureCell([{...signal, x:0, z:0}], [], () => 0) : stop ? new FurnitureCell([], [{...stop, x:0, z:0}], () => 0) :'));
  assert.ok(layer.includes('new SignCell(corner ? [{...corner,x:0,z:0}] : [], curb ? [{...curb,x:0,z:0}] : [], () => 0, undefined, this.atlas);'));
  assert.ok(layer.includes('const palm = buildPalms([local], this.treeClasses, () => 0, { x: 0, z: 0 });'));
  assert.ok(layer.includes('root.position.set(prop.x, this.standing(prop.x, prop.z), prop.z);'), 'set down at its foot, on the sidewalk the layer stands its props on (the capture reads where it is)');
  // (where the capture reads the answer: the knocked prop's root, and a foliage tree's record place)
  assert.ok(layer.includes('private readonly knocked = new Map<string, { cell: Cell; root: THREE.Group; axis: THREE.Vector3; age: number; dispose: () => void }>();'));
  assert.ok(layer.includes('private readonly knockedTrees = new Map<string, THREE.Group>();'));
  assert.ok(layer.includes("this.knockedTrees.set(tree[1] + ',' + tree[2], root);"));
  // (the standing street is drawn without a knocked prop, and put back whole by resetFallen)
  assert.ok(layer.includes('built.furniture = new FurnitureCell(cell.signals.filter(r => !this.knocked.has(r.id)), cell.stopSigns.filter(r => !this.knocked.has(r.id)), this.standing, this.opts.signals, this.pool);'));
  assert.ok(layer.includes('resetFallen(): void {'));
  const tool = read('visionos/tools/capture-scenery.mjs');
  for (const line of [
    "const { StreetDetailLayer } = await import('/src/render/street-detail.ts');",
    'proto.stepFallen = function (...args) { cap.detail = this; return step.apply(this, args); };',
    'if (!detail.topple({ id: p.id, x: p.x, z: p.z }, 1, 0)) { out.push({ id: p.id, built: false }); continue; }',
    'const root = detail.knocked.get(p.id).root;',
    "if (detail.knockedTrees.size > trees) rec.tree = [...detail.knockedTrees.keys()].pop().split(',').map(Number);",
    'detail.resetFallen();',
  ]) assert.ok(tool.includes(line), line);
  // the fall itself: 0.75 s, about the level axis across the push, to 1.49 rad
  assert.ok(layer.includes('this.knocked.set(prop.id, {cell, root, axis:new THREE.Vector3(dz,0,-dx).normalize(), age:0, dispose});'));
  assert.ok(layer.includes('part.age = Math.min(.75, part.age + dt);') && layer.includes('const t = part.age / .75;'));
  assert.ok(layer.includes('part.root.quaternion.setFromAxisAngle(part.axis, 1.49 * t * (.35 + .65*t));'));
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SceneData.swift');
  assert.ok(kit.includes('public static let seconds = 0.75') && kit.includes('return 1.49 * t * (0.35 + 0.65 * t)'));
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  // (the same axis: up crossed with the push is (dz, 0, -dx))
  assert.ok(session.includes('falls.append((e, simd_normalize(simd_cross(SIMD3(0, 1, 0), dir)), 0, e.orientation, event.kind == "lamp"))'));
  assert.ok(session.includes('falls[i].t = min(1, falls[i].t + Float(dt / (lamp ? LampFall.seconds : PropFall.seconds)))'));
  assert.ok(session.includes('let angle = lamp ? LampFall.angle(Double(falls[i].t)) : PropFall.angle(Double(falls[i].t))'));
  assert.ok(session.includes('simd_quatf(angle: Float(angle), axis: falls[i].axis) * falls[i].rest'));
  // (and the app draws a stand-in only where the pack does not draw the game's own)
  assert.ok(session.includes('let built = try SceneAssembly.props(manifest.props.filter { !drawnProps.contains($0.id) })'));
  // (the game's own is lifted out of its chunk when it is knocked, and stood up again by a new drive, as resetFallen does)
  assert.ok(session.includes('guard let id = event.id, let e = props[id] ?? models[id] else { continue }'));
  assert.ok(session.includes('let rest = try FCMeshBuilder.mesh(for: source, in: file, without: held.gone(from: node, with: Array(models.keys)))'));
  assert.ok(session.includes('falls.removeAll()\n            standScenery()'));
});

test('the street\'s furnishings are still stood, struck, thrown and drawn as the game\'s scene code does it', async () => {
  // The lamp posts, bollards and light furniture are placed by the game's scene code, so the
  // scenery capture reads where they stand (visionos/tools/capture-scenery.mjs `furnishings`) and
  // the drive core runs the game's rules on them (drive-core.mjs furnish, FURNISHINGS). These are
  // the lines of the game both lean on.
  const { FURNISHINGS } = await import('../core/drive-core.mjs');
  const core = read('visionos/core/drive-core.mjs');
  const short = (n) => String(n).replace(/^0/, '');
  // -- a lamp post: a prop of breakable-props.mjs with a lamp's mass and break speed, 0.16 m round
  const roadside = read('waterfront/roadside.js');
  assert.ok(roadside.includes(`fixtures.push({id,index,style,kind:'lamp',x:point.x,z:point.z,...PROP_SPECS.lamp,r:${short(FURNISHINGS.lampR)}});`), 'roadside.js addLamp');
  assert.ok(core.includes("fix({ id: lamp.id, kind: 'lamp', x: lamp.x, z: lamp.z, ...PROP_SPECS.lamp, r: FURNISHINGS.lampR });"));
  // -- the bollards: fixed circles, listed after the lamps
  const ferry = read('waterfront/embarcadero/ferry-lamps.js');
  assert.ok(ferry.includes(`sites.push({kind:'bollard',id:'ferry-stone:'+side+':'+i,x,z,y:ground(x,z),r:${short(FURNISHINGS.stoneR)}});`), 'ferry-lamps.js crossingStones');
  assert.ok(roadside.includes('const stones=crossingStones(ferryTransform(),(x,z)=>meshGroundHeight(world,x,z));') && roadside.includes('fixtures.push(...stones);'));
  // -- the roadside's grid: the car meets the fixtures of its cell and the eight round it, then the world's props within 9 m
  assert.ok(roadside.includes(`const key = Math.floor(item.x / ${FURNISHINGS.cellM}) + ',' + Math.floor(item.z / ${FURNISHINGS.cellM});`));
  assert.ok(roadside.includes(`const cx = Math.floor(car.x / ${FURNISHINGS.cellM}),`) && roadside.includes(`cz = Math.floor(car.z / ${FURNISHINGS.cellM}),`));
  assert.ok(roadside.includes("for(const prop of bySegment.get(cx+dx+','+(cz+dz))??[]) {") && roadside.includes('const obstacle=breakables.obstacle(prop,car);'));
  assert.ok(roadside.includes('for (const prop of propsNear(world, car.x, car.z, 9)) {'));
  assert.ok(roadside.includes('const breakables=createBreakableProps(lampFalls);'));
  // -- the light furniture: which kinds, and the item the layer hands the game's knockables
  const layer = read('waterfront/street-furniture-layer.js');
  assert.ok(layer.includes(`const KNOCKED_HERE = new Set([${FURNISHINGS.knocked.map((k) => `'${k}'`).join(', ')}]);`), 'street-furniture-layer.js KNOCKED_HERE');
  assert.ok(layer.includes("out.push({ key: 'layer:' + item.key, kind: item.kind, x: item.x, z: item.z, y: item.y, yaw: item.yaw });"));
  assert.ok(layer.includes('if (!KNOCKED_HERE.has(item.kind) || Math.abs(item.x - point.x) > reach + 1 || Math.abs(item.z - point.z) > reach + 1 || !kept(item)) continue;'));
  assert.ok(core.includes('light = placed(f.knockables).filter((k) => FURNISHINGS.knocked.includes(k.kind)).map((k) => ({ key: k.id, kind: k.kind, x: k.x, z: k.z, y: finite(k.y), yaw: finite(k.yaw) }));'));
  // (the weight and size are the knockables' own table's, knockables/weights.mjs, which the core runs as it is)
  // (drawn knocked: the game's rigid body, its base `at` = centre + q (0, -cy, 0), turned by q)
  assert.ok(layer.includes('if (knocked) knockedMatrix(knocked, matrix);'));
  const pose = read('waterfront/knockables/pose.js');
  for (const line of ['turn.fromArray(pose.q);', 'at.set(0, -pose.cy, 0).applyQuaternion(turn);', 'at.x += pose.x; at.y += pose.y; at.z += pose.z;', 'return out.compose(at, turn, one);']) assert.ok(pose.includes(line), `pose.js ${line}`);
  assert.ok(core.includes('const at = [pose.x + w * tx + y * tz, pose.y - cy + (z * tx - x * tz), pose.z + w * tz - y * tx];'));
  assert.ok(core.includes("events.push({ type: 'knock', id: key, kind: pose.kind, x: at[0], y: at[1], z: at[2], q: turn, rest: Boolean(pose.rest) });"));
  // -- the tick: the car's body first, then the things it reached are thrown (the player's car only), on the street's floor,
  // off its walls and short of anyone on foot; a heavy blow joins the car's contacts
  const main = read('waterfront/main.js');
  assert.ok(main.includes('const streetFloor = (x, z) => ground(x, z) + CURB_BASE_LIFT + tireHeight(x, z);'));
  assert.ok(main.includes('const knocks = createKnocks({ floor: streetFloor, blocked: (x, z, r) => circleBlocked(world, x, z, r),\n    people: (point) => peopleBy(point) });'));
  assert.ok(main.includes('const near = (p) => Math.abs(p.x - point.x) < 20 && Math.abs(p.z - point.z) < 20;'));
  assert.ok(main.includes("return [...(crossings?.people ?? []).filter((p) => near(p) && notRobot(p)), ...(promenade?.state.people ?? []).filter((p) => near(p) && notRobot(p)), ...(neighborhoodWalkers?.nearby(point) ?? []).filter((p) => p.person && notRobot(p)), ...(walking.player && near(walking.player) ? [walking.player] : [])];"));
  assert.ok(core.includes('const knocks = harness ? createKnocks() : createKnocks({ floor: (x, z) => ground(x, z) + CURB_BASE_LIFT + tyre(x, z), blocked: (x, z, r) => circleBlocked(world, x, z, r), people: knockPeople });'));
  assert.ok(core.includes('return [...(crossings?.people ?? NO_ONE).filter(near), ...(crowd?.people ?? NO_ONE).filter(near), ...(streetWalkers ? streetWalkers.nearby(point) : NO_ONE).filter((p) => p.person)];'));
  const stepAt = main.indexOf('car = knocks.step(car, DT, contacts);');
  assert.ok(stepAt > main.indexOf('if (!parkedHere && !aboard) ({ car, suspension, advanced } = stepCarBody({ world, car, input, obstacles, contacts, suspension,') && stepAt < main.indexOf('suspension = collisionJolt(suspension, before, advanced, contacts, DT);'));
  assert.ok(core.includes('car = knocks.step(car, DT, contacts);') && core.includes('if (!harness) knockLight(contacts);'));
  // -- a broken lamp post's fall (waterfront/falling-lamps.js) and the kit's LampFall
  const falling = read('waterfront/falling-lamps.js');
  assert.ok(falling.includes('const restAngle = Math.PI * .49;'));
  assert.ok(falling.includes('const angle = Math.min(restAngle, .60 * fall.age + 2.25 * fall.age ** 2);'));
  assert.ok(falling.includes('const fall = { index, foot, originals, axis: new T.Vector3(dz, 0, -dx).normalize(), age: 0 };'));
  assert.ok(falling.includes('pivot.makeTranslation(foot.x, foot.y, foot.z)'), 'about its foot');
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SceneData.swift');
  assert.ok(kit.includes('public static let rate = 0.60') && kit.includes('public static let gather = 2.25') && kit.includes('public static let rest = Double.pi * 0.49'));
  assert.ok(kit.includes('return min(rest, rate * age + gather * age * age)'));
  // -- the app: the record goes to the core whole, before the drive is set up; a knocked thing is placed as the game's pose says
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  // (and so are the people: both start the drive again, so both come before the loop is made)
  const setUp = ['if let street { core.furnish(scenery: street) }', 'let took = (try? core.populate(people: walkers, inRace: racePeople)) ?? 0', 'let loop = DriveLoop(core: core, slice: slice, eye: eye, plan: plan, kept: kept, ghost: ghost)'].map((line) => session.indexOf(line));
  assert.ok(setUp[0] > 0 && setUp[1] > setUp[0] && setUp[2] > setUp[1] && setUp[2] - setUp[0] < 900, `DriveSession's set-up of the core: ${setUp.join(' ')}`);
  assert.ok(session.includes('e.position = SIMD3(Float(x), Float(y), Float(z))'));
  assert.ok(session.includes('if let q = event.q { e.orientation = simd_normalize(simd_quatf(ix: Float(q[0]), iy: Float(q[1]), iz: Float(q[2]), r: Float(q[3]))) }'));
  assert.ok(read('visionos/core/bridge.mjs').includes("furnish: (text) => { const n = core.furnish(String(text ?? '')); return n.lamps + n.stones + n.knockables; },"));
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift').includes('let count = number("furnish", [text])'));
  // -- the capture: the batches it names the furnishings by, and the game's near-model distances it serves changed
  const tool = read('visionos/tools/capture-scenery.mjs');
  assert.ok(roadside.includes("pole.name='waterfront-'+style+'-frames';") && roadside.includes("head.name='waterfront-'+style+'-lenses';"));
  assert.ok(roadside.includes('const fixtures = [], lamps = { mast: [], lantern: [], ferry: [], embarcadero: [] };'), 'the four styles of lamp');
  // (the Ferry Building's pendants, and the same without the banner along The Embarcadero, named for each)
  assert.ok(ferry.includes("export function ferryLamps(points,batch,lightWash,{ banner = true, name = 'Ferry Building', passCull = null } = {}) {"));
  assert.ok(ferry.includes("pole.name=name+' twin pendants';bulbs.name=name+' lamp glass';"));
  assert.ok(roadside.includes("if(lamps.embarcadero.length)fallViews.embarcadero=ferryLamps(lamps.embarcadero,batch,lightWash,{ banner:false, name:'Embarcadero', passCull:scene.isScene?passCullFor(scene):null });"));
  assert.ok(ferry.includes("stones.name='Ferry Building granite bollards';"));
  assert.ok(ferry.includes('o.position.set(p.x,p.y+.288,p.z);o.rotation.y=i*1.96;'), 'a stone is a ball with its middle 0.288 m over the ground');
  assert.ok(layer.includes("group.name = 'street-furniture';"));
  assert.ok(layer.includes("mesh.name = 'street-furniture-' + kind + (store === far ? '-lod1' : '') + (list.length > 1 ? '-' + i : '');"));
  // (a hydrant has one model at every distance: the capture takes its only batch, ONE_MODEL)
  const furnitureModels = JSON.parse(read('public/models/street/furniture.json'));
  assert.ok(furnitureModels.models.hydrant && !furnitureModels.lod1.hydrant, 'furniture.json: the hydrant has no far model');
  for (const line of [
    "'waterfront-mast-frames': 'mast', 'waterfront-mast-lenses': 'mast',",
    "'waterfront-lantern-frames': 'lantern', 'waterfront-lantern-lenses': 'lantern',",
    "'Ferry Building twin pendants': 'ferry', 'Ferry Building lamp glass': 'ferry',",
    "'Embarcadero twin pendants': 'embarcadero', 'Embarcadero lamp glass': 'embarcadero',",
    "const STONE_BATCH = 'Ferry Building granite bollards';",
    "const ONE_MODEL = Object.freeze(['hydrant']);",
    "const LIGHT_BATCH = new RegExp(`^street-furniture/street-furniture-(${FURNISHINGS.knocked.filter((k) => !ONE_MODEL.includes(k)).join('|')})-lod1(-\\\\d+)?$`",
    "+ `|^street-furniture/street-furniture-(${ONE_MODEL.join('|')})(-\\\\d+)?$`);",
  ]) assert.ok(tool.includes(line), line);
  // (the lamps' close-up batch copies the far batch's nearest lamps and hides nothing of the far batch's places)
  const lampModels = read('waterfront/street-lamp-models.js');
  assert.ok(lampModels.includes('mesh.name = `waterfront-${style}-${part}-near`;') && tool.includes('const LAMP_NEAR = /^waterfront-.+-near$/;'));
  assert.ok(lampModels.includes("if ( lampHide > 0.5 ) transformed = vec3( 0.0 );"), 'a far lamp with a close-up copy is hidden in the shader, not moved');
  // (FAR_MODELS: each line the capture serves changed is in the game's file once, as the tool itself checks when it runs)
  const table = tool.slice(tool.indexOf('const FAR_MODELS = ['), tool.indexOf('];', tool.indexOf('const FAR_MODELS = [')));
  const rows = [...table.matchAll(/^\s*\['([^']+)', (['"])(.+?)\2, (['"])(.+?)\4\],$/gm)].map((m) => ({ path: m[1], from: m[3], to: m[5] }));
  assert.equal(rows.length, 8, 'the six near-model distances, the park trees\' hero level and the tree pictures');
  for (const row of rows) {
    const file = read(row.path.startsWith('/models/') ? 'public' + row.path : row.path.slice(1));
    assert.equal(file.split(row.from).length - 1, 1, `${row.path} has \`${row.from}\` once`);
    assert.notEqual(row.from, row.to);
  }
});

test('the kerb-parked cars are still filled, drawn, met and shoved as main.js and parked-view.js do', async () => {
  const { PARKED_VIEW } = await import('../core/drive-core.mjs');
  const core = read('visionos/core/drive-core.mjs');
  // -- which cars are drawn and at which tier, and the pose and paint of each (waterfront/parked-view.js render)
  const view = read('waterfront/parked-view.js');
  assert.ok(view.includes(`const STEP_M = ${PARKED_VIEW.stepM};`) && view.includes('if (!force && Math.hypot(car.x - seenX, car.z - seenZ) < STEP_M && !parked.cars.some((v) => v.awake))'), 'looked at again every 8 m, or while a car moves');
  assert.ok(view.includes('if (v.taken) { tierOf.delete(v); continue; }'), 'a car kept off the street is not drawn');
  // (the draw distance without the distance bodies, which the headset does not carry: car-finish/distance-cars.js draws
  // a family's far body out to PARKED_END_M where the page has it, else the cars end at PLAIN_END_M)
  assert.ok(view.includes(`export const PARKED_END_M = 380, PLAIN_END_M = ${PARKED_VIEW.drawM};`) && view.includes('const range = bodies?.has(v.model.id) ? PARKED_END_M + 2 * STEP_M : v.drawRange ?? PLAIN_END_M;')
    && view.includes('if (d2 > range ** 2) {'), 'the draw distance');
  assert.ok(view.includes('const tier = fleetTier(Math.sqrt(d2), tierOf.get(v));'), 'the tier from the distance and the tier before');
  assert.ok(view.includes(`if (d2 < ${PARKED_VIEW.shadeM} ** 2) shade.place(shaded++, pose.matrix, v.model.bodyWidthM, v.model.lengthM);`), 'the contact shade');
  assert.ok(view.includes('placeVehicle(pose, null, c, null, vehicleSurface, undefined, v.rock);'));
  assert.ok(view.includes('color.set(parkedTint(v, STREET_COLORS));'));
  assert.ok(core.includes('if (v.taken || d2 > (v.drawRange ?? PARKED_VIEW.drawM) ** 2) {') && core.includes('const tier = fleetTier(Math.sqrt(d2), was);'));
  assert.ok(core.includes('id: v.id, model: v.model.id, tint: parkedTint(v, STREET_COLORS),'));
  const ground = read('waterfront/vehicle-ground.mjs');
  assert.ok(ground.includes("chassis.rotation.set(p.pitch + (rock?.pitch ?? 0), -c.heading, -p.roll + (rock?.roll ?? 0), 'YXZ');"), 'the rock on top of the ground\'s pitch and roll');
  assert.ok(core.includes('return { x: c.x, y: p.y, z: c.z, heading: c.heading, pitch: p.pitch + (v.rock?.pitch ?? 0), roll: p.roll - (v.rock?.roll ?? 0) };'));
  // (what the view's surface answers: a wheel's deck, where a car on all four wheels is drawn level
  // (Pier 3's landing), else the ground's plane; Pier 45's drawLift lifts no car the slice parks)
  assert.ok(main.includes('deckAt: wheelDeck,') && main.includes('drawLift: bakeryDrawLift,') && main.includes('plane: c => sampleGround(world, c.x, c.z, c.heading, c.y),'));
  // (Pier 39's streetcar platform: pier39/site.js platformTop, the lines platformHeight had, core/decks.mjs pier39Platform)
  assert.ok(main.includes('return southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? streetcarPlatform(x, z);') && main.includes('const streetcarPlatform = platformTop(ground);'));
  assert.ok(core.includes('const parkedSurface = Object.freeze({ deckAt: wheelDeck, plane: (c) => sampleGround(world, c.x, c.z, c.heading, c.y) });'));
  assert.ok(core.includes('const wheelDeck = (x, z) => southDeck?.(x, z) ?? platform?.(x, z) ?? null;'));
  // (Pier 3's landing lot: the game's own landingParkedCars on the south waterfront's decks, after the kerb cars)
  assert.ok(main.includes('if (parkedLevel() > 0) parked.cars.push(...thinParked([...bakeryParkedCars(world), ...presidio.parkedCars(), ...presidio.terminusParkedCars(), ...landingParkedCars(southWaterfront.deckHeight),'));
  assert.ok(core.includes('const landing = southDeck ? thinParked(landingParkedCars(southDeck), level) : [];'));
  assert.ok(core.indexOf('made.cars.push(...landing);') > core.indexOf('const made = createParked(world, roads, route, record);') && core.indexOf('made.cars.push(...landing);') < core.indexOf('for (const show of record.show ?? []) {'));
  assert.ok(main.includes('showParked(sceneryViewer, parkedDirty);'));
  // -- the fleet: the street variants after the show cars (the lots and the show cars' picking: export-slice.mjs gameParked reads those lines itself)
  const show = main.indexOf('placeShowCars(parked.cars, ['), variant = main.indexOf('for (const v of parked.cars) v.model = streetVariant(v.model, v.seed >>> 20);');
  assert.ok(show > 0 && variant > show);
  assert.ok(core.indexOf('for (const v of made.cars) v.model = streetVariant(v.model, v.seed >>> 20);') > core.indexOf('Object.assign(v, { model, mass: model.mass, tint: show.tint, show: true, occupied: Boolean(show.occupied) });'));
  const sports = read('waterfront/sports-cars.mjs');
  assert.ok(sports.includes('Object.assign(v, { model, mass: model.mass, tint: a, show: true, occupied: i % 2 === 1 });'));
  // -- met: among what the cab and the rivals meet, after the roadside (main.js nearbyObjects)
  const nearby = main.slice(main.indexOf('function nearbyObjects(point, onFoot = false) {'), main.indexOf('...(multiplayer?.obstacles(point) ?? [])];'));
  assert.ok(nearby.indexOf('...street.nearby(point)') > 0 && nearby.indexOf('...parked.nearby(point)') > nearby.indexOf('...street.nearby(point)'));
  assert.ok(main.includes('body: { obstacles: (p) => [...nearbyObjects(p), ...beachCarBarrier(p)],'), 'the rivals meet them too');
  assert.ok(core.indexOf('if (fleet) obstacles.push(...fleet.nearby(car));') > core.indexOf('let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []), ...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car), ...beach].filter((c) => !c.knock);'));
  assert.ok(core.includes('street: harness ? null : (point) => around(point).concat(beachCarBarrier(point)),') && core.includes('const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []), ...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point), ...(south ? south.standing(point) : []), ...ferryStallContacts(tents, point, stalls ? knocks : null), ...(art ? art.nearby(point) : []), ...(fleet ? fleet.nearby(point) : []), ...(traffic ? traffic.nearby(point) : []), ...railsNear(point), ...(wharfCars ? wharfCars.nearby(point) : []), ...(cable ? cable.nearby(point) : []), ...kerbNearby(point)];'));
  // -- shoved: after the roadside's props, before the race hears of the tick's contacts
  const order = ['street.update(DT, contacts);', 'parked.update(contacts, peopleNear);', 'race.impacts(contacts);'].map((line) => main.indexOf(line));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'main.js step order');
  const mine = ['breakables.update(contacts);', 'shoveParked(contacts);', 'race?.impacts(contacts);'].map((line) => core.indexOf(line));
  assert.ok(mine[0] > 0 && mine[0] < mine[1] && mine[1] < mine[2]);
  // -- the opening race's street, and a new drive
  // (main.js clearKerbCars: a race's zones and, always, the missions' rings and the trail's crossings, which the slice carries)
  assert.ok(main.includes('kerbCars: clearKerbCars },') && main.includes('clearKerbCars([]);'));
  assert.ok(main.includes("const missionRings = params.get('missions') === 'off' || params.get('loops') === 'off' ? [] : ringRoom([...MISSIONS, robotNight()]);"));
  assert.ok(main.includes('const all = [...zones, ...missionRings, ...crossingCircles(2.4)];\n    city.streetLife?.keepOut?.(all); parked.keepOut(all); parkedDirty = true;'));
  assert.ok(read('visionos/tools/export-slice.mjs').includes('export const kerbClearZones = () => [...ringRoom([...MISSIONS, robotNight()]), ...crossingCircles(2.4)].map(({ x, z, r }) => ({ x, z, r }));'));
  assert.ok(core.includes('const all = [...zones, ...kerbClear];\n    fleet?.keepOut(all);\n    kept = keepOutLookup(all);\n    life?.keepOut(all);'));
  assert.ok(read('waterfront/race/index.js').includes('body?.kerbCars?.(raceKeepOut(course, gridSlots(gridCourse, field.length + 1), field.length >= CHASE.cars));'));
  assert.ok(core.includes('clearKerbs(raceKeepOut(race.course, race.slots, race.entries.length >= CHASE.cars), Boolean(race.course.opening));'));
  assert.ok(read('visionos/core/race-session.mjs').includes('const order = orderFor(course, seed, entries.length), slots = gridSlots(course, entries.length + 1);'));
  // (the race's kerbs stay clear after it: race/index.js says so, and no line of main.js's reset clears them)
  assert.ok(read('waterfront/race/index.js').includes('// away after it, so none pops back in beside the finish)'));
  assert.ok(!main.slice(main.indexOf('    knocks.reset();\n    street.reset();'), main.indexOf('    showParked(car, true);\n  };')).includes('clearKerbCars'));
  assert.ok(main.includes('    parked.reset();\n'));
  assert.ok(core.includes('fleet?.reset();'));
  // -- the app: a car's colour goes on the paint parts over their own, the chassis is placed as the
  // game's, and the middle model stands in for the near one where the family has no close-up file
  // (the tiers' files: near, middle, far; family-models.js vehicleFamilyTiers `near ?? mid`)
  assert.ok(view.includes('if (paint) own.setColor(k, set.count, color);'));
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Parked.swift').includes('func part(_ i: Int) -> Float { srgbEncoded(t[i] * (i < base.count ? base[i] : 1)) }'));
  const cars = read('visionos/FogCityVision/Sources/ParkedCars.swift');
  assert.ok(cars.includes('let out = prototype.materials(painted: { ParkedPaint.tint(tint, over: $0) })'));
  assert.ok(cars.includes('let c = colour(own.base)'));
  assert.ok(cars.includes('car.entity.transform = Transform(matrix: view.pose(of: i).chassisMatrix * prototype.local)'));
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/CockpitRig.swift').includes('translation(self[.x], self[.y], self[.z]) * rotationY(-self[.heading]) * rotationX(self[.pitch]) * rotationZ(-self[.roll])'));
  const { FLEET_TIER_FILES } = await import('../../waterfront/fleet-tiers.mjs');
  assert.deepEqual(FLEET_TIER_FILES, ['.lod0.glb', '.glb', '.lod2.glb']);
  assert.ok(read('waterfront/family-models.js').includes('.then(([near, mid, far]) => ({ near: near ?? mid, mid, far: far ?? mid }));'));
  assert.equal(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SceneData.swift').split('public func drawn(at tier: Int) -> Tier { tier >= 2 ? far : tier <= 0 ? (near ?? mid) : mid }').length, 3, 'the parked and the traffic models');
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift').includes('decoded(ParkedInfo.self, "parked")'));
  assert.ok(read('visionos/FogCityVision/Sources/DriveSession.swift').includes('parked?.apply(out.events)'));
});

test('the neighbourhood\'s kerb cars are still captured, looked up, met, shoved, drawn and kept out as street-life/index.js and main.js do', async () => {
  const { KERB } = await import('../core/drive-core.mjs');
  const core = read('visionos/core/drive-core.mjs'), index = read('waterfront/street-life/index.js'), tool = read('visionos/tools/capture-scenery.mjs');
  const both = (line, why) => { assert.ok(index.includes(line), `index.js: ${why ?? line}`); assert.ok(core.includes(line), `drive-core.mjs: ${why ?? line}`); };
  // -- the capture: a ?perf page hands the street life out; its cars that stand, and whether the kerb is planned
  assert.ok(index.includes("try { if (new URLSearchParams(globalThis.location?.search ?? '').has('perf')) globalThis.__fcStreetLife = api; } catch { /* no page */ }"));
  assert.ok(index.includes('    plannedOver(box) {\n') && index.includes('    standingCars(box) {\n'));
  assert.ok(index.includes('for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const c of carIndex.get(i + \',\' + j) ?? []) out.push(c);'), 'standingCars hands out the records themselves');
  assert.ok(tool.includes('const life = window.__fcStreetLife, cap = window.__cap;') && tool.includes('for (const c of life.standingCars(box)) {') && tool.includes('planned = life.plannedOver(box);'));
  // (a car park's cars are registered with a callback, a shoved car has its own sim state: neither is a planned kerb car at its kerb)
  assert.ok(index.includes('        c.lotChanged = changed;\n') && read('waterfront/street-life/kerb-cars.mjs').includes('      c.sim = moved;\n'));
  assert.ok(tool.includes("if (typeof c.lotChanged === 'function') { out.lots++; continue; }") && tool.includes('if (c.sim) { out.moved++; continue; }'));
  // -- drawn: the batch's pieces are the kit's in the kit's order, in the world's frame, each car at
  // the fleet's lift over its place, turned YXZ (index.js put, carEuler), its paint where the kit says
  assert.ok(index.includes('  const kit = buildKit();\n  const names = Object.keys(kit);\n'));
  assert.ok(index.includes('const ids = new Map(names.map((n) => [n, mesh.addGeometry(geometryOf(kit[n]))]));'));
  // (the near batch holds the kit's pieces less its cars' bodies, which the bake names its pieces by)
  assert.ok(index.includes('const isCar = (n) => /^car(far)?-/.test(n), pieces = names.filter((n) => !isCar(n));') && index.includes("const near = make(14000, 'street-life:near', true, pieces),"));
  assert.ok(tool.includes('const kit = buildKit(), names = Object.keys(kit).filter((n) => !/^car(far)?-/.test(n));'));
  assert.ok(index.includes("mesh.name = name;") && index.includes("'street-life:near'") && tool.includes("const near = scene.getObjectByName('street-life:near');"));
  assert.ok(index.includes("function carEuler(p) { e.set((p.pitch ?? 0) - (p.rock?.pitch ?? 0), p.angle, (p.roll ?? 0) - (p.rock?.roll ?? 0), 'YXZ'); }"));
  // (a car thrown over is lifted by how it lies: street-vehicles.mjs rockLift; the capture bakes cars standing, rock null)
  assert.ok(index.includes('m4.compose(v.set(p.x, p.y + (p.half ? fleetDrawLift(p.x, p.z) + rockLift(p.rock) : 0), p.z), q.setFromEuler(e), s.set(p.sx, p.sy, p.sz));'));
  assert.ok(index.includes('m4.compose(v.set(c.x, c.y + fleetDrawLift(c.x, c.z) + rockLift(c.rock), c.z), q.setFromEuler(e), s.set(c.sx, c.sy, c.sz));'), 'a shoved car is drawn the same way where it now is');
  assert.ok(index.includes('set.mesh.setColorAt(i, col.setRGB(p.color[0], p.color[1], p.color[2]));'));
  assert.ok(index.includes('  vColor.rgb *= mix( vec3( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb, fcPaint );'));
  assert.ok(index.includes("geo.setAttribute('fcPaint', new THREE.Float32BufferAttribute(g.paint, 1));"));
  assert.ok(tool.includes('const y = round6(car.y + fleetDrawLift(car.x, car.z));'));
  assert.ok(tool.includes('piece(KERB_PATH, car.piece).instances.push({ m: composeYXZ(car.x, y, car.z, car.pitch, car.angle, car.roll, car.sx, car.sy, car.sz), c: car.color, prop: K });'));
  assert.ok(tool.includes('cr *= 1 + (inst.c[0] - 1) * k; cg *= 1 + (inst.c[1] - 1) * k; cb *= 1 + (inst.c[2] - 1) * k;'));
  // (the same drawing in the chassis's terms, for the app: the kit's nose is at +z)
  assert.ok(read('waterfront/street-life/kerb-cars.mjs').includes('export const kerbHeading = (angle) => turn(Math.PI - angle);'));
  assert.ok(core.includes('return { x: c.x, y: c.y + fleetDrawLift(c.x, c.z) + rockLift(c.rock), z: c.z, heading: kerbHeading(c.angle),\n      pitch: (c.rock?.pitch ?? 0) - (c.pitch ?? 0), roll: (c.roll ?? 0) - (c.rock?.roll ?? 0) };'));
  // -- looked up: cells of 20 m, a box test, never a car kept out
  assert.ok(index.includes(`c.cell = Math.floor(c.x / ${KERB.cellM}) + ',' + Math.floor(c.z / ${KERB.cellM});`) && core.includes("c.cell = Math.floor(c.x / KERB.cellM) + ',' + Math.floor(c.z / KERB.cellM);"));
  assert.ok(index.includes(`const i0 = Math.floor((x - reach) / ${KERB.cellM}), i1 = Math.floor((x + reach) / ${KERB.cellM}), j0 = Math.floor((z - reach) / ${KERB.cellM}), j1 = Math.floor((z + reach) / ${KERB.cellM});`));
  assert.ok(core.includes('const i0 = Math.floor((x - reach) / KERB.cellM), i1 = Math.floor((x + reach) / KERB.cellM), j0 = Math.floor((z - reach) / KERB.cellM), j1 = Math.floor((z + reach) / KERB.cellM);'));
  both('if (Math.abs(c.x - x) <= reach && Math.abs(c.z - z) <= reach && !kept(c)) out.push(c);');
  // -- met: three circles along each car within 11 m, with the body the cab shoves
  assert.ok(index.includes(`for (const c of carsNear(point.x, point.z, ${KERB.meetM})) {`) && core.includes('for (const c of kerbNear(point.x, point.z, KERB.meetM)) {'));
  both('const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r;');
  both('for (const a of [-along, 0, along]) out.push({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body });');
  assert.ok(index.includes('const body = onFoot ? kerbCar(c)?.body ?? kerb.body(c) : fixed ? undefined : kerb.body(c);') && core.includes('const body = kerb.body(c);'));
  // -- shoved: the blow, then every struck car slides on among the kerb cars within 7 m of it
  assert.ok(index.includes(`      kerb.hit(contacts);\n      if (!kerb.moving()) return;\n      for (const c of kerb.step(world, dt, (c) => carsNear(c.x, c.z, ${KERB.othersM}), people)) {`));
  assert.ok(core.includes('    kerb.hit(contacts);\n    const moved = kerb.moving() ? kerb.step(world, DT, (c) => kerbNear(c.x, c.z, KERB.othersM), peopleNear) : [];'));
  assert.ok(index.includes("const cell = Math.floor(c.x / 20) + ',' + Math.floor(c.z / 20);\n        if (cell !== c.cell) { unindexCar(c); indexCar(c); }"));
  assert.ok(core.includes("const cell = Math.floor(c.x / KERB.cellM) + ',' + Math.floor(c.z / KERB.cellM);\n      if (cell !== c.cell) { unindexKerb(c); indexKerb(c); }"));
  // -- main.js: met after the parked cars and before the race's own, by cab and rivals; stepped after the parked cars
  const nearby = main.slice(main.indexOf('function nearbyObjects(point, onFoot = false) {'), main.indexOf('...(multiplayer?.obstacles(point) ?? [])];'));
  const met = ['...parked.nearby(point)', '...city.streetLife.nearby(point, { onFoot })', '...(race?.obstacles(point) ?? [])'].map((line) => nearby.indexOf(line));
  assert.ok(met[0] > 0 && met[0] < met[1] && met[1] < met[2], 'main.js nearbyObjects');
  const mine = ['if (fleet) obstacles.push(...fleet.nearby(car));', 'if ((kerbCars.length || life) && !harness) obstacles.push(...kerbNearby(car));', 'if (race) obstacles = [...race.filter(obstacles), ...race.obstacles(car)];'].map((line) => core.indexOf(line));
  assert.ok(mine[0] > 0 && mine[0] < mine[1] && mine[1] < mine[2]);
  const order = ['parked.update(contacts, peopleNear);', 'city.streetLife.step?.(contacts, world, DT, peopleNear);', 'race.impacts(contacts);'].map((line) => main.indexOf(line));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'main.js step order');
  const stepped = ['shoveParked(contacts);', 'shoveKerb(contacts);', 'race?.impacts(contacts);'].map((line) => core.indexOf(line));
  assert.ok(stepped[0] > 0 && stepped[0] < stepped[1] && stepped[1] < stepped[2]);
  // -- kept out: a race's zones and the rings and crossings go to the street life as to the parked fleet
  assert.ok(main.includes('city.streetLife?.keepOut?.(all); parked.keepOut(all); parkedDirty = true;'));
  assert.ok(index.includes('    keepOut(zones = []) {\n      kept = keepOutLookup(zones);'));
  assert.ok(core.includes('    fleet?.keepOut(all);\n    kept = keepOutLookup(all);\n    life?.keepOut(all);'));
  // (the scenery leaves out a car kept off its kerb on every drive, as a core on a new drive says)
  assert.ok(tool.includes('const free = createDriveCore(slice), kerbAway = (point) => free.keptOut(point);') && tool.includes('if (kerbAway?.(planned)) continue;'));
  // (the pack holds the cars the race keeps out apart, as a core at the race's start says: the app hides those nodes)
  assert.ok(tool.includes('racing.startRace({ rivals: 0 });') && tool.includes('onCourse = (point) => racing.keptOut(point);'));
  // -- the assisted drive's stop past the line: the game's test of a fare's stop, and its place beside a parked row
  const journey = read('waterfront/journey.mjs');
  assert.ok(journey.includes('const passes = laneSide ? [[KERB_SEARCH_M, [KERB_SIDE_M]], [100, [KERB_SIDE_M, LANE_SIDE_M]]] : [[100, [KERB_SIDE_M]]];'));
  assert.ok(journey.includes('const out = Math.max(1, half - inset);') && journey.includes('const place = route.at(at, side * out);'));
  assert.ok(read('waterfront/city-dispatch.mjs').includes('if (kerb && !kerbFree(route, p, kerb.standing, kerb.settled ? (box) => kerb.settled(box, car) : null)) return false;'));
  assert.ok(core.includes('const free = (stop) => kerbFree(route, { ...stop, side: 1 }, standing);'));
  assert.ok(core.includes('const beside = at(Math.max(1, route.street(s).width / 2 - LANE_SIDE_M));'));
  // -- the app: a shoved car is carried from where it stood by the chassis's own turn (CockpitRig's), and the race's cars hidden
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Kerb.swift');
  assert.ok(kit.includes('simd_quatf(rotationY(-self[.heading]) * rotationX(self[.pitch]) * rotationZ(-self[.roll]))'));
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/CockpitRig.swift').includes('translation(self[.x], self[.y], self[.z]) * rotationY(-self[.heading]) * rotationX(self[.pitch]) * rotationZ(-self[.roll])'));
  assert.ok(kit.includes('let turn = simd_normalize(chassisTurn * home.chassisTurn.inverse)') && kit.includes('return (turn, to + turn.act(foot - from))'));
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift').includes('decoded(KerbInfo.self, "kerb")'));
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SceneData.swift').includes('public static let courseKerbSuffix = ":kerb-course"'));
  assert.ok(tool.includes("const HELD_NODES = { held: 'props', kerb: 'kerb', 'kerb-course': 'kerb-course', trees: 'trees', relief: 'relief' };"));
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  assert.ok(session.includes('shoveKerb(out.events)') && session.includes('hasSuffix(SceneryManifest.courseKerbSuffix)'));
});

test('the moving traffic is still made, met, stepped and started again as main.js does, and the slice still carries what traffic.mjs reads', async () => {
  const { ACTIVE_RANGE, SPAWN_REACH, RESPAWN_HIDDEN } = await import('../../waterfront/traffic.mjs');
  const { EMBARCADERO } = await import('../core/slices.mjs');
  const core = read('visionos/core/drive-core.mjs'), mine = read('visionos/core/slice-traffic.mjs'), traffic = read('waterfront/traffic.mjs'), tool = read('visionos/tools/export-slice.mjs');
  // -- made: on the game's world, its north route, its streets and its intersections
  assert.ok(main.includes('const route=south ? makeBallparkRoute(roads) : northRoute;'));
  const { TRAFFIC_OPTIONS } = await import('../core/slice-traffic.mjs');
  // (made in steps behind the start menu: traffic.mjs `export const createTraffic = (...args) => runSteps(trafficSteps(...args));`)
  assert.ok(main.includes(`const traffic = await pieces(trafficSteps(world, route, roads, intersections, { ambientCars: ${TRAFFIC_OPTIONS.ambientCars} }));`));
  assert.ok(read('waterfront/traffic.mjs').includes('export const createTraffic = (...args) => runSteps(trafficSteps(...args));'));
  assert.ok(read('waterfront/world.mjs').includes('intersections: makeIntersections(roads, signals, markings, furniture) };'));
  assert.ok(mine.includes('const traffic = createTraffic(world, route, streets, intersections, TRAFFIC_OPTIONS);'));
  assert.ok(tool.includes('const game = createTraffic(world, route, roads, loaded.intersections, TRAFFIC_OPTIONS);'));
  const lines = read('waterfront/intersections.mjs');
  // (what makeIntersections reads of its four arguments: the slice's record gives exactly these)
  assert.ok(lines.includes('const lit=new Set(signals.signals.map(signal=>signal.node));\n  const controls=new Map(buildTrafficSignals(buildSignalGraph(roads,lit),signals));'));
  assert.ok(lines.includes('const junctions=new Map(markings.junctions.map(raw=>[raw.id,raw]));'));
  assert.ok(lines.includes('const stops=new Set(furniture.stopSigns.map(sign=>sign.id));'));
  assert.ok(read('src/sim/traffic-signals.ts').includes('const controlled = new Map(file.signals.filter(signal => signal.kind === "signal").map(signal => [signal.node, signal]));'));
  assert.ok(lines.includes('export const SIGHT_M=64;') && lines.includes('if(!next||next.s-metres>SIGHT_M)return null;'), 'a car acts on a rule within 64 m of it');
  // -- met: after the parked cars, before the kerb cars and the race's own, by the cab and by every rival
  const nearby = main.slice(main.indexOf('function nearbyObjects(point, onFoot = false) {'), main.indexOf('...(multiplayer?.obstacles(point) ?? [])];'));
  const met = ['...parked.nearby(point)', '...traffic.nearby(point)', '...city.streetLife.nearby(point, { onFoot })', '...(race?.obstacles(point) ?? [])'].map((line) => nearby.indexOf(line));
  assert.ok(met[0] > 0 && met[0] < met[1] && met[1] < met[2] && met[2] < met[3], 'main.js nearbyObjects');
  const own = ['if (fleet) obstacles.push(...fleet.nearby(car));', 'if (traffic) obstacles.push(...traffic.nearby(car));', 'if ((kerbCars.length || life) && !harness) obstacles.push(...kerbNearby(car));', 'if (race) obstacles = [...race.filter(obstacles), ...race.obstacles(car)];'].map((line) => core.indexOf(line));
  assert.ok(own[0] > 0 && own[0] < own[1] && own[1] < own[2] && own[2] < own[3]);
  // -- the range a car is stepped in is taken from whoever asked last: the cab, a rival, or the lookup of people near a shoved car
  assert.ok(traffic.includes('v.active = !v.taken && !v.gone && Math.hypot(player.x - c.x, player.z - c.z) < ACTIVE_RANGE;'));
  assert.ok(main.includes('const peopleNear = (p) => { const out = everyoneBy(p).map((w) => (w.person ? w : { x: w.x, z: w.z, r: .35, person: true }));'));
  // (everyoneBy: the lookup's people, then within 14 m each way the crowd's people, its guests, its others, the fare's
  // rider while they show and the park's grown-ups on their feet within 20 m; the core asks the same, in that order)
  assert.ok(main.includes("const near = (p) => Math.abs(p.x - point.x) < 14 && Math.abs(p.z - point.z) < 14 && notRobot(p), { people, others = runClub.people?.(), passenger } = promenade?.state ?? {};"));
  assert.ok(main.includes('return [...nearbyObjects(point).filter((o) => o.person), ...[people, guests, others, passenger?.visible ? [passenger] : null, window.__parkLife?.membersNear?.(point.x, point.z, 20)].flatMap((some) => (some ?? []).filter(near))];'));
  assert.ok(read('waterfront/park-life/index.js').includes('const membersNear = (x, z, radius) => standing.filter((p) => Math.hypot(p.x - x, p.z - z) <= radius);'));
  const flat = (text) => text.replace(/\s+/g, ' ').trim();
  assert.ok(flat(core).includes(flat('const peopleNear = (p) => { const near = streetWalkers ? streetWalkers.nearby(p) : []; traffic?.nearby(p);')));
  assert.ok(flat(core).includes(flat('const by = (w) => Math.abs(w.x - p.x) < 14 && Math.abs(w.z - p.z) < 14;')));
  assert.ok(flat(core).includes(flat('const members = parkLife ? parkLife.standing().filter((w) => Math.hypot(w.x - p.x, w.z - p.z) <= 20) : null;')));
  assert.ok(flat(core).includes(flat('for (const some of [crowd ? crowd.people : null, guests(), crowd ? crowd.others : null, passenger, members]) {')));
  assert.ok(flat(core).includes(flat('if (some) for (const w of some) if (by(w)) near.push(w.person ? w : { x: w.x, z: w.z, r: .35, person: true });')));
  // (main.js nearbyObjects asks the side streets' walkers before the traffic; the traffic's answer is not a person)
  assert.ok(main.includes('...shopLeaves, ...(neighborhoodWalkers?.nearby(point) ?? []).filter(notRobot), ') && main.indexOf('...(neighborhoodWalkers?.nearby(point) ?? [])') < main.indexOf('...traffic.nearby(point)'));
  assert.ok(core.includes('fleet.update(contacts, peopleNear);') && core.includes('life.step(contacts, world, DT, peopleNear);'));
  // -- stepped: after the parked cars, the kerb cars and the race's contacts, with the tick the game has already counted
  const order = ['simTick++;', 'parked.update(contacts, peopleNear);', 'city.streetLife.step?.(contacts, world, DT, peopleNear);', 'race.impacts(contacts);', 'traffic.update(contacts, car, simTick, movingPeople, [], peopleNear, streetViewer);'].map((line) => main.indexOf(line));
  assert.ok(order[0] > 0 && order.every((at, i) => i === 0 || at > order[i - 1]), 'main.js step order');
  const stepped = ['shoveParked(contacts);', 'shoveKerb(contacts);', 'race?.impacts(contacts);', 'traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());', 'tick++;\n    speedHistory.push(car.speed);'].map((line) => core.indexOf(line));
  assert.ok(stepped[0] > 0 && stepped.every((at, i) => i === 0 || at > stepped[i - 1]));
  // -- a new drive: the cars start on their own streets again
  const restart = main.slice(main.indexOf("$('restart').onclick = () => {"), main.indexOf("$('restart').onclick = () => {") + 700);
  assert.ok(restart.includes('traffic.reset();') && restart.includes('parked.reset();'));
  assert.ok(core.includes('traffic?.reset();'));
  // -- how far the game reads, which the slice's reaches are measured by (slices.mjs traffic; the core puts the cab back 0.7 x buffer from the route)
  const T = EMBARCADERO.traffic, strayM = EMBARCADERO.buffer * 0.7;
  assert.ok(core.includes('near.dist > def.buffer * 0.7'));
  assert.deepEqual([ACTIVE_RANGE, RESPAWN_HIDDEN, SPAWN_REACH], [420, 330, 410]);
  assert.ok(T.ground >= strayM + ACTIVE_RANGE + 20, 'the ground reaches every car that is stepped');
  assert.ok(T.rules >= strayM + ACTIVE_RANGE + 64 + 60, 'and the rules every line such a car acts on');
  assert.ok(traffic.includes('for (let hop = 0; hop < 6 && added < 900; hop++) {'), 'a car\'s way ahead: six streets or 900 m');
  assert.ok(traffic.includes('if (!v.deadEnd && pos.s > v.path.length - 110 && pos.dist < 12) {'), 'read again 110 m before its end');
  assert.ok(T.sure >= strayM + SPAWN_REACH + 900 + 500, 'exits are right as far as a way ahead is read from a street round the player');
  assert.ok(T.graph >= T.sure + 500);
  // -- the exporter's check of the cut graph follows traffic.mjs streetExits and deadExits
  assert.ok(traffic.includes("const DRIVABLE = ['residential', 'collector', 'arterial'];") && tool.includes("const TRAFFIC_KINDS = ['residential', 'collector', 'arterial'];"));
  // (a long street is also listed by the 200 m cells it passes, `far`, which only a search for a place reads)
  assert.ok(traffic.includes('if (!edge.name || !DRIVABLE.includes(edge.kind) || edge.points.length < 2) continue;\n    const [x, z] = edge.points[0], long = edge.points.some((p) => Math.abs(p[0] - x) > FAR_M || Math.abs(p[1] - z) > FAR_M);\n    add(edge, false, long);\n    if (!edge.oneway) add(edge, true, long);'));
  assert.ok(tool.includes('if (!trafficStreet(edge)) continue;\n    add(edge, false);\n    if (!edge.oneway) add(edge, true);'));
  assert.ok(traffic.includes('const leadsOn = (exits, exit, dead) => (exits.get(exit.to) ?? []).some((on) => on.edge !== exit.edge && !dead.has(on));')
    // (since Dec 30 a list of exits to ask again in place of passes over all of them till none changes: the same exits come out dead)
    && traffic.includes('if (blocked.has(exit.edge.id) || !leadsOn(exits, exit, dead)) add(exit);')
    && traffic.includes('while (ask.length) for (const exit of into.get(ask.pop().from) ?? []) if (!dead.has(exit) && !leadsOn(exits, exit, dead)) add(exit);'));
  assert.ok(tool.includes('if ((exits.get(exit.to) ?? []).some((on) => on.edge !== exit.edge && !dead.has(on))) continue;'));
  // -- the Marina pier's water survey on the one far tile the traffic's ground reaches
  assert.ok(read('waterfront/landscape/north-grades.mjs').includes("if (field && tile.tileId==='t-9_-3'){\n      // Harbor grading owns the adjacent street and promenade contact elevations.\n      return {...tile,ground:{...field,surveyedWater:(x,z)=>pierWater(x,z)??field.surveyedWater?.(x,z)??null}};"));
  const worldCode = read('visionos/core/slice-world.mjs');
  assert.ok(worldCode.includes("const SCOTT_PIER_TILE = 't-9_-3';") && worldCode.includes('surveyedWater: (x, z) => pierWater(x, z) ?? field.surveyedWater?.(x, z) ?? null'));
  // -- the highway over and under the streets: the game's world asks highwayLevel, with its walls among the tiles'
  // buildings; the slice keeps every wall on its tiles (export-slice.mjs) and its world asks the same
  const worldMjs = read('waterfront/world.mjs');
  const built = worldMjs.indexOf('const built = yield* buildWorldSteps(addHighwayWalls(addGateColliders(tiles, gates)));');
  assert.ok(built > 0 && worldMjs.indexOf('world.level = highwayLevel; // US 101 and Highway 1 pass over and under the streets') > built, 'world.mjs (the highway)');
  const simWorld = read('src/sim/world.ts'), walkable = simWorld.indexOf('let h = world.walkableGround?.(x,z) ?? meshGroundHeight(world, x, z);');
  assert.ok(walkable > 0 && simWorld.indexOf('if (world.level) h = world.level(x, z, feet, h);') > walkable, 'src/sim/world.ts surfaceHeight');
  assert.ok(worldCode.includes("import { highwayLevel } from '../../waterfront/highway/index.mjs';") && worldCode.includes('  world.level = highwayLevel;\n  return world;'), 'slice-world.mjs restoreWorld asks the game\'s highwayLevel');
  assert.ok(tool.includes('const highwayWallIds = new Set(highwayWalls().map((b) => b.id));') && tool.includes('if (highwayWallIds.has(b.id)) return true;'), 'export-slice.mjs keeps the highway walls');
});

test('the assisted drive among traffic still keeps the road rules as main.js keeps them for its guided cab', async () => {
  const core = read('visionos/core/drive-core.mjs');
  // -- made once: the passing, the stall monitor, the route's rules
  assert.ok(main.includes('const passing = createTourPassing(parkedLevel() > 0 ? (point, r) => city.streetLife.kerbCarsNear(point, r) : null);') && main.includes('const tourStall = createTourStallMonitor(), standoff = createStandoffMonitor();'));
  assert.ok(main.includes('let rules = intersections.forRoute(navigation);'));
  assert.ok(core.includes('controls: streets.intersections.controls, rules: streets.intersections.forRoute(route), state: {},'));
  assert.ok(core.includes('passing: createTourPassing((slice.parked?.level ?? 0) > 0 ? (point, r) => kerbNear(point.x, point.z, r) : null),\n    stall: createTourStallMonitor(), standoff: createStandoffMonitor(), waitingFor: null, signalWait: null,'));
  // -- each tick, in this order: the rule, what the cab stands for, its lane, its pace, the driver, the stall
  const lines = [
    'simTick++;',
    'const rule = drivingRule(rules, ruleState, intersections.controls, pos.s, car.speed, simTick);',
    'const passenger = autopilot?.stop ?? fareTarget(fare);',
    'const stopping = rule && (!passenger || rule.s < passenger.s) ? rule : null;',
    'waitingFor =\n      stopping && Math.abs(stopping.s - pos.s) < 4 && Math.abs(car.speed) < 1 ? stopping.kind : null;',
    "signalWait=waitingFor==='signal' ? secondsToGreen(intersections.controls,stopping.node,stopping.edge,simTick) : null;",
    'const stop = stopping ?? passenger;',
    "const lane = mode === 'tour'\n      ? passing.update(navigation, pos, car, traffic.vehicles, parked.cars, movingPeople, stop, DT)\n      : navigation.lane(pos.s);",
    'let pedestrianLimit = pedestrianSpeedLimit(car, movingPeople, 26.8);',
    "if (movingPeople.length && mode === 'tour' && Math.abs(lane - pos.d) > .25)\n      pedestrianLimit = pedestrianSpeedLimit({...navigation.at(pos.s, lane), speed: car.speed}, movingPeople, pedestrianLimit);",
    "const mergingAtCurb = mode === 'tour' && curbMergeBlocked(navigation, pos, car, lane, stop, traffic.vehicles);",
    "const cruise = mode === 'tour' ? (standStill || mergingAtCurb ? 0 : followingSpeed(car, traffic.vehicles, pedestrianLimit, { route: navigation, pos, lane })) : 17;",
    "if (mode === 'tour' && !standStill && cruise < 0.8 && Math.abs(car.speed) < 1 && !waitingFor)\n      waitingFor = pedestrianLimit < .8 ? 'crosswalk' : 'traffic';",
    ": mode === 'tour' ? tourInput(navigation, car, pos, stop, cruise, lane)",
    "const tryingToDrive = mode === 'tour' && !walking.player && !handlingDoor && !standStill\n      && !waitingFor && cruise > 1.5 && Math.abs(input.throttle) > .3 && input.brake < .05;",
    "const standingOff = standoff.step(car, mode === 'tour' && !walking.player && !handlingDoor && !standStill ? waitingFor : null, waitingFor === 'traffic' && facedByTraffic(car, traffic.vehicles), DT);",
    'if (tourStall.step(car, tryingToDrive, DT) || standingOff) {',
    'const people = [...(crossings?.crossing ?? []), ...(promenade?.state.people ?? [])]\n        .map(person => ({x:person.x, z:person.z, r:.35}));',
    'const open = clearTourLane(navigation, pos.s, stop, world, ground,\n        point => [...nearbyObjects(point), ...beachCarBarrier(point), ...people]);',
    'if (open && recoverCab(open, { rescue: true })) return;',
    'const limits = carLimits(car, suspension, roadFeel.wheels, wetness, {',
  ].map((line) => main.indexOf(line));
  assert.ok(lines[0] > 0 && lines.every((at, i) => i === 0 || at > lines[i - 1]), `main.js step, tour mode: ${lines.join(' ')}`);
  // (the lines of readRule and assistInput: a shift reads the same rule before them, in shiftBefore)
  const readFrom = core.indexOf('function readRule(near) {');
  const own = [
    'const rule = drivingRule(guide.rules, guide.state, guide.controls, near.s, car.speed, tick + 1);',
    'const stopping = rule && rule.s < finishStop.s ? rule : null;',
    'guide.waitingFor = stopping && Math.abs(stopping.s - near.s) < 4 && Math.abs(car.speed) < 1 ? stopping.kind : null;',
    "guide.signalWait = guide.waitingFor === 'signal' ? secondsToGreen(guide.controls, stopping.node, stopping.edge, tick + 1) : null;",
    'let limit = pedestrianSpeedLimit(car, movingNow, pace);',
    'if (movingNow.length && Math.abs(lane - near.d) > 0.25) limit = pedestrianSpeedLimit({ ...way.at(near.s, lane), speed: car.speed }, movingNow, limit);',
    'stop = shift ? fareNow.stop : stopping ?? finishStop;',
    'offset = within(guide.passing.update(way, near, car, traffic.vehicles, fleet?.cars ?? [], movingNow, stop, DT));',
    'const limit = pedestrianLimit(offset);',
    'const mergingAtCurb = curbMergeBlocked(way, near, car, offset, stop, traffic.vehicles);',
    'speed = standStill || mergingAtCurb ? 0 : followingSpeed(car, traffic.vehicles, limit, { route: way, pos: near, lane: offset });',
    "if (pace >= 0.8 && !standStill && speed < 0.8 && Math.abs(car.speed) < 1 && !guide.waitingFor) guide.waitingFor = limit < 0.8 ? 'crosswalk' : 'traffic';",
    'const drive = tourInput(way, car, near, stop, speed, offset);',
    'const tryingToDrive = slow === 0 && !atDoor && !standStill && !guide.waitingFor && speed > 1.5 && Math.abs(drive.throttle) > 0.3 && drive.brake < 0.05;',
    "const standingOff = guide.standoff.step(car, !atDoor && !standStill ? guide.waitingFor : null, guide.waitingFor === 'traffic' && facedByTraffic(car, traffic.vehicles), DT);",
    'if (guide.stall.step(car, tryingToDrive, DT) || standingOff) {',
    'const everyone = [...(crossings?.crossing ?? NO_ONE), ...(crowd?.people ?? NO_ONE)].map((person) => ({ x: person.x, z: person.z, r: 0.35 }));',
    'const open = clearTourLane(way, near.s, stop, world, ground, (point) => [...around(point), ...beachCarBarrier(point), ...everyone]);',
    "if (open) return { tour: true, throttle: 0, steer: 0, brake: 1, putAt: open };",
  ].map((line) => core.indexOf(line, readFrom));
  assert.ok(readFrom > 0 && own[0] > 0 && own.every((at, i) => i === 0 || at > own[i - 1]), `drive-core.mjs assistInput: ${own.join(' ')}`);
  // (the streets the cab follows: main.js `navigation`, the course until a ride's streets take its place)
  assert.ok(core.includes('const way = navigation;') && core.includes('let navigation = route;'));
  // (the rule's tick is the one the traffic is stepped with)
  assert.ok(core.includes('traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());'));
  // -- the stalled cab stood on the clear stretch: a new car there, its rules started over, and that tick moves nothing
  const put = main.slice(main.indexOf('function recoverCab(safePose, { rescue = false, cover = true, keepDriving = false } = {}) {'), main.indexOf('function recoverCab(safePose, { rescue = false, cover = true, keepDriving = false } = {}) {') + 2000);
  assert.ok(read('waterfront/race/index.js').includes('export { carLimits, standStill, stepCarBody, wholeCar } from \'./car-step.mjs\';') && main.includes('standStill as restingCar'));
  assert.ok(core.includes('({ car, suspension } = restingCar({ world, car, suspension, tireHeight: tyre, dt: DT }));\n      car = { ...car, speed };'));
  for (const line of ['tourStall.reset();\n    passing.reset();', 'const put = makeCar(p.x,p.z,p.heading,p.y), road = outing?.deck?.(put), under = road ? levelRoad : tireHeight;\n    ({ car, suspension } = restingCar({ world: road?.world ?? world, car: put, suspension: restingSuspension(wheelSupports(put,under)), tireHeight: under, rideSurface: road?.rideSurface, dt: DT }));', 'ruleState = {};\n    waitingFor = null;'])
    assert.ok(put.includes(line), line);
  assert.ok(core.includes('if (raw.putAt) {') && core.includes('place(raw.putAt);'));
  assert.ok(core.includes('car = { ...makeCar(pose.x, pose.z, pose.heading, ground(pose.x, pose.z)), speed };'));
  assert.ok(core.includes('guide.state = {};\n    guide.waitingFor = null;\n    guide.signalWait = null;\n    guide.readAt = null;\n    guide.passing.reset();\n    guide.stall.reset();'));
  // -- the rule is read every tick whoever drives (the game's `const rule = drivingRule(` is outside any mode's branch)
  const ruleAt = main.indexOf('const rule = drivingRule(rules, ruleState, intersections.controls, pos.s, car.speed, simTick);');
  assert.equal(main.slice(ruleAt - 15, ruleAt), 'simTick++;\n    ', 'main.js step reads the rule right after it counts its tick, in every mode');
  assert.ok(core.includes('const stopping = shift ? fareNow.stopping : readRule(near);'));
  assert.ok(core.includes('if (guide && guide.readAt !== tick + 1) readRule(navigation.nearest(car.x, car.z));'));
  // -- what stands near a point, for that clear stretch and for the race's cars
  assert.ok(core.includes('const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []), ...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point), ...(south ? south.standing(point) : []), ...ferryStallContacts(tents, point, stalls ? knocks : null), ...(art ? art.nearby(point) : []), ...(fleet ? fleet.nearby(point) : []), ...(traffic ? traffic.nearby(point) : []), ...railsNear(point), ...(wharfCars ? wharfCars.nearby(point) : []), ...(cable ? cable.nearby(point) : []), ...kerbNearby(point)];'));
  // -- the wait at a red light as the game's dashboard words it
  assert.ok(read('waterfront/instruments.js').includes("export const greenNote = (note, seconds) => [note, 'Green in ' + seconds + ' s'].filter(Boolean).join(' · ');"));
});

test('the traffic is still shown, tinted and turned as traffic-view.js does, and kept off the race\'s course as race/index.js keeps it', async () => {
  const { FLEET_TIER_EDGES_M, FLEET_TIER_HYSTERESIS_M } = await import('../../waterfront/fleet-tiers.mjs');
  const { TRAFFIC_VIEW } = await import('../core/drive-core.mjs');
  const view = read('waterfront/traffic-view.js'), core = read('visionos/core/drive-core.mjs'), tool = read('visionos/tools/export-scene.mjs');
  const index = read('waterfront/race/index.js'), session = read('visionos/core/race-session.mjs'), rules = read('waterfront/race/race-traffic.mjs');
  // -- which cars are drawn, at which tier, and where: the view's own lines, in its order
  const shown = [
    'const distance = Math.hypot(player.x - c.x, player.z - c.z);',
    'root.visible = distance < (car.body ? DRAWN_M : 310) && !v.taken;',
    'const tier = fleetTier(distance, car.tier), body = tier === 2 && Boolean(bodies?.has(v.model.id));',
    'placeVehicle(root, null, c, null, vehicleSurface, undefined, v.rock);',
    "w.rotation.order = 'YXZ';",
    'w.rotation.x -= (c.speed * dt) / v.model.wheelRadiusM;',
    'if (k % 4 < 2) w.rotation.y = -c.steer;',
  ].map((line) => view.indexOf(line));
  assert.ok(shown[0] > 0 && shown.every((at, i) => i === 0 || at > shown[i - 1]), `traffic-view.js update: ${shown.join(' ')}`);
  assert.deepEqual([TRAFFIC_VIEW.drawM, TRAFFIC_VIEW.edges, TRAFFIC_VIEW.hysteresis], [310, FLEET_TIER_EDGES_M, FLEET_TIER_HYSTERESIS_M]);
  const own = [
    'const c = v.state, distance = Math.hypot(car.x - c.x, car.z - c.z);',
    'if (!(distance < TRAFFIC_VIEW.drawM) || v.taken) return;',
    'trafficTiers[i] = fleetTier(distance, trafficTiers[i]);',
    'const p = parkedPose(v, c);',
    'out.push(i, trafficTiers[i], lampGlow(i), p.x, p.y, p.z, p.heading, p.pitch, p.roll, 0, 0, 0, c.steer ?? 0, c.speed ?? 0, 1, 0, 0, 0, 0, 0);',
  ].map((line) => core.indexOf(line));
  assert.ok(own[0] > 0 && own.every((at, i) => i === 0 || at > own[i - 1]), `drive-core.mjs trafficPacked: ${own.join(' ')}`);
  // (the view is given the game's own surface, and the cab's place to measure from)
  assert.ok(main.includes('createTrafficView(scene, traffic, vehicleSurface)'));
  assert.ok(main.includes("trafficView.update(worldHold.focus(sceneFocus), mode === 'intro' || mode === 'flight' ? 0 : dt);"));
  // -- each car's colour, on every `paint` part, with the fleet's paint finish; the wheels by their names
  for (const line of [
    "if (o.material.name !== 'paint') return;",
    'const m = fleetPaint(o.material);',
    'v.paint ??= STREET_COLORS[i % STREET_COLORS.length];',
    'm.color.set(v.paint);',
    "wheels: tiers.flatMap((t) => ['FL', 'FR', 'RL', 'RR'].map((n) => t.getObjectByName('wheel_' + n))),",
  ]) assert.ok(view.includes(line), line);
  assert.ok(core.includes('paint: v.paint ?? STREET_COLORS[i % STREET_COLORS.length], wheelRadius: v.model.wheelRadiusM'));
  assert.ok(tool.includes("if (m.name !== 'paint') continue;") && tool.includes('const finish = fleetPaint(new MeshPhysicalMaterial({'), 'the traffic\'s paint finish');
  assert.ok(tool.includes("wheels: model.nodes.filter((n) => /^wheel_[FR][LR]$/.test(n.name)).map((n) => ({ node: n.name, radius: round(n.matrix[13], 4), steer: /^wheel_F/.test(n.name) })),"));
  // -- the race: the cars on its course round the player leave (all at once on the way to the grid, then twice a second the ones
  // out of sight), and come back at its end (race-traffic.mjs clearCourse, the game's own, run by both)
  const clear = rules.slice(rules.indexOf('export function clearCourse('), rules.indexOf('export function yieldToRacers('));
  for (const line of [
    'if (v.taken || hidden.has(v)) continue;',
    'if (Math.hypot(c.x - car.x, c.z - car.z) > (all ? 320 : ACTIVE_RANGE) || (!all && traffic.seenAt?.(c))) continue;',
    'if (!leavesForRace(v, route.nearest(c.x, c.z), rule)) continue;',
    'hidden.set(v, c);\n    v.state = { ...c, x: c.x + 1e5, z: c.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };\n    v.active = false;',
    'const canBeNear = besideBox(route.path);',
    'traffic?.close?.((x, z) => canBeNear(x, z) && leavesForRace({}, route.nearest(x, z), rule));',
  ]) assert.ok(clear.includes(line), `race-traffic.mjs clearCourse: ${line}`);
  assert.ok(index.includes("import { clearCourse, yieldToRacers, trafficAhead, courseKeepOut, raceKeepOut, onCourse } from './race-traffic.mjs';") && session.includes("import { clearCourse, trafficAhead } from '../../waterfront/race/race-traffic.mjs';"));
  assert.ok(index.includes('const clearStreet = (car, all = false) => { if (!trailerTraffic) clearCourse(traffic, hidden, car, course, { route, finish, all }); };'));
  assert.ok(session.includes('const clearStreet = (car, all = false) => { clearCourse(traffic, hidden, car, course, { route, finish, all }); };'));
  const restore = 'function restoreCourse() {\n    traffic?.open?.();\n    if (traffic?.putBack) traffic.putBack(hidden);\n    else for (const [v, c] of hidden) if (!v.taken) v.state = c;\n    hidden.clear();\n  }';
  assert.ok(index.includes(restore) && session.includes(restore), 'restoreCourse');
  // (a trailer take's switch, never on in a game)
  assert.ok(index.includes('trailerTraffic = false,'));
  assert.ok(index.includes('clearStreet(gridPose, true); // (the view goes to the grid with the player)') && session.includes('clearStreet(grid, true);'));
  for (const line of ['if (state.tick % 30 === 0) clearStreet(car);'])
    { assert.ok(index.includes(line), line); assert.ok(session.includes(line), line); }
  const ended = index.slice(index.indexOf("case 'end':"), index.indexOf("case 'end':") + 400);
  assert.ok(ended.includes('restoreCourse();'), 'race/index.js handle end');
  assert.ok(session.includes("if (e.type === 'end') { restoreCourse(); farStreet.clear(); }"));
  assert.ok(core.includes('race?.restoreCourse();'), 'a new drive has the street\'s cars back');
  // -- the rivals see the street's cars ahead, and the traffic gives way to them from the grid to the result
  assert.ok(index.includes('out.push(...trafficAhead(traffic?.vehicles, point));'));
  assert.ok(session.includes('if (traffic) out.push(...trafficAhead(traffic.vehicles, point));'));
  assert.ok(index.includes("const ACTIVE = ['grid', 'countdown', 'racing', 'banner', 'result'];"));
  assert.ok(session.includes("const RACE_ACTIVE = ['grid', 'countdown', 'racing', 'banner', 'result'];"));
  // (and after a race, while the field it had drives on, `afterField`: the headset ends a race's field with it, the README's gap list)
  assert.ok(index.includes('yieldToRacers(traffic, () => (ACTIVE.includes(state.phase) || afterField ? [...(dax ? [dax.car] : []), ...others.map((it) => it.d.car)] : []));'));
  assert.ok(rules.includes('const wrapped = (contacts, player, tick, people, _others, ...rest) => update(contacts, player, tick, people, racers(), ...rest);'));
  assert.ok(session.includes('racers: () => (RACE_ACTIVE.includes(state.phase) ? rivals.map((it) => it.d.car) : []),'));
  assert.ok(core.includes('traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());'));
  // -- among the street's vehicles the race counts a near miss of one, and lets its car through them for a put-back's grace
  // (people never stop the car: they are not in its step, `nearbyObjects(car).filter(o => !o.person)`; the core gives none)
  assert.ok(main.includes('wrecks.clear(deck ? traffic.nearby(car) : knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person), ...beachCarBarrier(car), ...parkedTaxi, ...rampTrucks.obstacles(car)])), car);'), 'the race filters what the car\'s step meets');
  const filter = [
    'filter(obstacles) {',
    'lastBodies = obstacles;',
    'if (state.tick >= graceUntil) return obstacles;',
    'return obstacles.filter((c) => c.person || !c.body || c.body.breakSpeed !== undefined);',
  ].map((line) => index.indexOf(line));
  assert.ok(filter.every((at, i) => at > 0 && (i === 0 || at > filter[i - 1])) && filter.at(-1) - filter[0] < 260, 'race/index.js filter');
  assert.ok(session.includes('lastBodies = list;') && session.includes('if (state.tick >= graceUntil) return list;'));
  assert.ok(session.includes('return list.filter((c) => c.person || !c.body || c.body.breakSpeed !== undefined);'));
  assert.ok(core.includes('if (race) obstacles = [...race.filter(obstacles), ...race.obstacles(car)];'));
  assert.ok(index.includes('for (const c of lastBodies) {'));
  assert.ok(index.includes("if (!b?.key || c.person || b.breakSpeed !== undefined || out.has(b.key) || b.key.startsWith('kerb-')) continue;"));
  assert.ok(session.includes("if (!b?.key || c.person || b.breakSpeed !== undefined || seen.has(b.key) || b.key.startsWith('kerb-')) continue;"));
  const body = '{ key: b.key, x: b.x ?? c.x, z: b.z ?? c.z, vx: b.vx ?? 0, vz: b.vz ?? 0, heading: b.box?.heading ?? 0, hl: b.box?.hl ?? c.r, hw: b.box?.hw ?? c.r }';
  assert.ok(index.includes(`out.set(b.key, ${body});`) && session.includes(`bodies.push(${body});`), 'a near miss\'s body');
  assert.ok(index.includes('const nm = nearMisses(car, nearBodies(), nearMemory, state.tick);'));
});

test('a struck litter bin\'s trash is still spilled by knocks.mjs and drawn as spill-view.js draws it', async () => {
  // The core runs the game's knocks, whose bodies the trash is; it tells the app each piece as the view draws it
  // (visionos/tests/spill.spec-node.mjs holds the two together every tick), and export-scene takes the view's shapes.
  const { SPILL } = await import('../../waterfront/knockables/knocks.mjs');
  assert.deepEqual([...new Set(SPILL.kinds)], ['spill-bag', 'spill-cup', 'spill-paper', 'spill-box'], 'the kinds the scene\'s bin-spill.fcm has a node for');
  const knocks = read('waterfront/knockables/knocks.mjs');
  for (const line of [
    "const spillOf = (it) => it.kind !== 'litter-bin' ? [] : SPILL.kinds.map((kind, i) => ({",
    'const trash = it.parts ? [] : spillOf(it);',
    'for (const [key, b] of loose) { if (over <= 0) break; if (spills(b.kind)) { loose.delete(key); over--; } }',
    'spilled(fn) { for (const s of loose.values()) if (spills(s.kind)) fn(s.kind, s); },',
    'changes: () => changes,',
  ]) assert.ok(knocks.includes(line), `knocks.mjs ${line}`);
  const view = read('waterfront/knockables/spill-view.js');
  for (const line of [
    "import { knockedMatrix } from './pose.js';",
    'if (drawn === knocks.changes() && !(shown && knocks.moving())) return;',
    'knocks.spilled((kind, body) => {',
    'if (m.count < SPILL.most) { m.setMatrixAt(m.count++, knockedMatrix(body, matrix)); shown++; }',
    'mesh.name = kind; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;',
    // (made with room for SPILL.most and that count, so the first bin's frame draws every slot: the spec tells the view again)
    'const mesh = new T.InstancedMesh(geometry, new T.MeshStandardMaterial(look), SPILL.most);',
  ]) assert.ok(view.includes(line), `spill-view.js ${line}`);
  const main = read('waterfront/main.js');
  assert.ok(main.includes('const spill = createSpillView(scene, knocks);') && main.includes('spill.update();'), 'main.js draws the trash of its one knocks');
  const core = read('visionos/core/drive-core.mjs');
  for (const line of [
    'if (knocks.changes() === spillChanges && !spillAwake && !(spilt.size && knocks.moving())) return;',
    'knocks.spilled((kind, body) => {',
    'const { at, turn } = knockDrawn(body, 0);',
    "events.push({ type: 'spill', index: seen.index, kind, x: at[0], y: at[1], z: at[2], q: turn, rest: Boolean(body.rest) });",
    "if (hide.length) events.push({ type: 'spill', hide });",
  ]) assert.ok(core.includes(line), `drive-core.mjs ${line}`);
  const flungAt = core.indexOf('flung.set(key, Boolean(pose.rest));');
  assert.ok(flungAt > 0 && core.indexOf('tellSpill();', flungAt) - flungAt < 60, 'told after the knocked things, each tick the knocks step');
  assert.ok(core.indexOf('spilt.clear();') > core.indexOf('flung.clear();'), 'and none at a new drive');
  assert.ok(read('visionos/tools/export-scene.mjs').includes("createSpillView({ add: (mesh) => meshes.push(mesh) }, { changes: () => 1, moving: () => false, spilled: (fn) => { for (const kind of SPILL.kinds) fn(kind, one); } }).update();"));
  // -- the app: each piece where the drive says, the trash cleared with the knocked things at a new drive
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  assert.ok(session.includes('spill?.take(out.events)') && session.includes('runClub?.standAll()\n        spill?.clear()'));
  assert.ok(read('visionos/FogCityVision/Sources/SpillView.swift').includes('entity.transform = Transform(matrix: piece.matrix)'));
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Spill.swift');
  assert.ok(kit.includes('var m = simd_float4x4(simd_normalize(turn))') && kit.includes('m.columns.3 = SIMD4<Float>(Float(x), Float(y), Float(z), 1)'), 'turned by q about its base, moved to where the base lies');
});

test('the work zone\'s cones still stand, are met, knocked, drawn and stood up again as roadside.js does', async () => {
  const { CONES } = await import('../core/drive-core.mjs');
  const roadside = read('waterfront/roadside.js'), core = read('visionos/core/drive-core.mjs'), tool = read('visionos/tools/export-scene.mjs');
  const weights = read('waterfront/knockables/weights.mjs');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  // -- where they stand and what they are: the game's lines, in its order (knockables: { key, kind, x, y, z, yaw })
  const made = [
    'const cones = [61, 65, 69].map((s, i) => {',
    'const p = route.at(s, route.street(s).width / 2 - 0.65),',
    "key: 'cone-' + i,",
    "kind: 'cone',",
    'x: p.x,',
    'y: 0,',
    'z: p.z,',
    'yaw: 0,',
    "propLoader.loadAsync(CITY_ASSET_ROOT + 'models/traffic-cone.glb').then(({ scene: model }) => {",
    'm.position.y = 0.0075; // the primitive foot started 7.5 mm above the root',
    'm.rotation.y = i * 2.4;',
    'c.root.clear();',
  ].map((line) => roadside.indexOf(line));
  assert.ok(made.every((at, i) => at > 0 && (i === 0 || at > made[i - 1])), `roadside.js makes its cones another way (${made})`);
  assert.deepEqual([[...CONES.at], CONES.inset, CONES.r, CONES.modelLift, CONES.modelTurn], [[61, 65, 69], 0.65, 0.2, 0.0075, 2.4]);
  // (a cone's weight and size are the knockables' table's, which the core runs as it is)
  assert.ok(weights.includes('cone: row(3.6, [0.36, 0.72, 0.36], 0.25),'));
  assert.ok(core.includes('const coneHome = (s) => route.at(s, route.street(s).width / 2 - CONES.inset);'));
  assert.ok(core.includes("return { key: 'cone-' + i, kind: 'cone', x: p.x, y: 0, z: p.z, yaw: 0, drawn: null, settled: true };"));
  assert.ok(tool.includes("const CONE_MODEL = 'public/models/traffic-cone.glb';"), 'the app draws the game\'s cone model');
  // -- the knockables' third source, after the furniture layer's and the kit's (main.js creates the roadside after them)
  const source = 'knocks?.add({ near: (point, reach) => cones.filter((c) => Math.abs(c.x - point.x) < reach + 1 && Math.abs(c.z - point.z) < reach + 1) });';
  assert.ok(roadside.includes(source));
  assert.ok(core.includes(source.replace('knocks?.add', 'if (cones.length) knocks.add')));
  inOrder(main, ['const furniture = params.get(\'furniture\') === \'0\' ? null : createStreetFurnitureLayer(scene, { knocks,', 'const streetFurniture = createStreetFurniture(scene,{knocks,',
    'const street = harborGrade.wrapRoadside(createRoadside(scene, route, world, curbs, roads, streetJson, knocks, standing, (x, z) => junctionTop(x, z) !== null));'], 'main.js (knockable sources)');
  inOrder(core, ['const knocks = harness ? createKnocks() :', 'knocks.add({', 'const kit = harness ? null :', 'if (cones.length) knocks.add('], 'drive-core.mjs (knockable sources)');
  // -- a car meets a standing one within 12 m, after the roadside's props (nearby), the player's and a rival's alike; the player's leaves it to the knocks
  const near = roadside.indexOf('for (const c of cones) if (!knocks?.knocked(c.key) && Math.hypot(car.x - c.x, car.z - c.z) < 12) out.push({ x: c.x, z: c.z, r: 0.2, person: false, knock: c.key });');
  assert.ok(near > roadside.indexOf('for (const prop of propsNear(world, car.x, car.z, 9)) {') && roadside.indexOf('return out;', near) - near < 200);
  assert.equal(CONES.reachM, 12);
  assert.ok(core.includes('for (const c of cones) if (!knocks.knocked(c.key) && Math.hypot(car.x - c.x, car.z - c.z) < CONES.reachM) out.push({ x: c.x, z: c.z, r: CONES.r, person: false, knock: c.key });'));
  assert.ok(core.includes('for (const c of cones) if (!knocks.knocked(c.key) && Math.hypot(point.x - c.x, point.z - c.z) < CONES.reachM) out.push({ x: c.x, z: c.z, r: CONES.r, person: false, knock: c.key });'));
  assert.ok(main.includes('wrecks.clear(deck ? traffic.nearby(car) : knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person),') && core.includes('...obstaclesNear(car), ...beach].filter((c) => !c.knock);'));
  // -- drawn at the knocks' pose once loose (roadside.js update and drawCone), standing at its place till then
  const update = [
    'function update(dt, contacts) {',
    'breakables.update(contacts);',
    'for (const c of cones) {',
    'const pose = knocks?.pose(c.key) ?? null;',
    'if (pose === c.drawn && (!pose || c.settled)) continue;',
    'drawCone(c, pose);',
    'function drawCone(c, pose) {',
    'c.drawn = pose; c.settled = !pose || pose.rest;',
    'if (pose) knockedMatrix(pose, c.root.matrix);',
    'else c.root.matrix.makeTranslation(c.x, c.y, c.z);',
  ].map((line) => roadside.indexOf(line));
  assert.ok(update.every((at, i) => at > 0 && (i === 0 || at > update[i - 1])) && update.at(-1) - update[0] < 900, `roadside.js draws its cones another way (${update})`);
  inOrder(core, ['function conePose(c, i) {', 'const pose = knocks.pose(c.key);',
    'if (!pose) return { x: c.x, y: c.y + CONES.modelLift, z: c.z, heading: -(i * CONES.modelTurn) || 0, tilt: 0 };',
    'const { at, turn } = knockDrawn({ ...pose, cy: pose.cy - CONES.modelLift }, -i * CONES.modelTurn);',
    'return { x: at[0], y: at[1], z: at[2], heading: 0, q: turn, tilt: tiltOf(pose) };',
    'function stepCones() {', 'const pose = knocks.pose(c.key);', 'if (pose === c.drawn && (!pose || c.settled)) return;', 'c.drawn = pose; c.settled = !pose || Boolean(pose.rest);'], 'drive-core.mjs (drawn)');
  // (roadside.js cones(): a loose one's tilt from upright, body.mjs tiltOf)
  assert.ok(roadside.includes('return { id: c.key, x: pose?.x ?? c.x, z: pose?.z ?? c.z, vx: pose?.vx ?? 0, vz: pose?.vz ?? 0, tilt: pose ? tiltOf(pose) : 0, mass: weightOf(\'cone\').kg };'));
  // -- the car's tick knocks them right after its body moved (main.js `car = knocks.step(car, DT, contacts)`), draws them after the props it broke, and a new drive stands them up
  assert.ok(main.includes('street.update(DT, contacts);') && main.includes('street.reset();') && main.includes('knocks.reset();'));
  assert.ok(core.includes('breakables.update(contacts);\n    stepCones();') && core.includes('if (!light.length && !bikeShare && !runClub && !jefferson && !kit?.knockable.size && !cones.length && !stallItems.length && !streetWalkers) return;'));
  const reset = roadside.indexOf('function reset() {', update.at(-1));
  for (const line of ['breakables.reset();', 'c.y = meshGroundHeight(world, c.x, c.z) + 0.22 + curbs.contact(c.x, c.z);', 'drawCone(c, null);']) assert.ok(roadside.indexOf(line, reset) > reset && roadside.indexOf(line, reset) - reset < 260, line);
  assert.ok(core.includes('c.y = meshGroundHeight(world, c.x, c.z) + CONES.lift + kerbContact(c.x, c.z);') && core.includes('c.drawn = null; c.settled = true;'));
  assert.ok(core.includes('knocks.reset();') && core.includes('standCones();\n    if (view) { parkedView(true); kerbView(); kerbWholeView(true); coneView(); }'));
});
test('the moving cars\' stop lamps are still lit as traffic-view.js and taxi-lighting/fleet.js light them, for the weather the scene is exported in', async () => {
  const { TRAFFIC_LAMPS, DRIVE_WEATHER, TRAFFIC_VIEW } = await import('../core/drive-core.mjs');
  const { WEATHER_LAMPS, FLEET_EMISSIVE } = await import('../../waterfront/taxi-lighting/conditions.mjs');
  const view = read('waterfront/traffic-view.js'), fleet = read('waterfront/taxi-lighting/fleet.js'), cab = read('waterfront/taxi-lighting/index.js');
  const core = read('visionos/core/drive-core.mjs'), tool = read('visionos/tools/export-scene.mjs');
  // -- which parts are lenses and the colour they glow in: buildCar's lines, in their order
  const build = [
    "if (o.material.name.startsWith('light_taillight')) {",
    'o.material = o.material.clone();',
    'o.material.emissive.setHex(0xde180a);',
    'tail.push(o.material);',
    'lamps: fleet.adopt(root, tail),',
  ].map((line) => view.indexOf(line));
  assert.ok(build.every((at, i) => at > 0 && (i === 0 || at > build[i - 1])), `traffic-view.js buildCar: ${build.join(' ')}`);
  assert.equal(TRAFFIC_LAMPS.material, 'light_taillight');
  assert.equal(parseInt(TRAFFIC_LAMPS.tail.slice(1), 16), 0xde180a);
  for (const line of [
    "tail: parts.map((q, i) => (model.materials[q.material]?.name?.startsWith(TRAFFIC_LAMPS.material) ? i : -1)).filter((i) => i >= 0),",
    'tail: partsOf(model.nodes, (name) => name.startsWith(TRAFFIC_LAMPS.material)),',
  ]) assert.ok(tool.includes(line), line);
  // -- each drawn car's lamps a frame, by its brake flag and its speed, after it is found in sight
  // (a car the game draws as a distance body goes on to DRAWN_M, 328 m; the headset draws no distance bodies, the README's gap list, so its cars end at 310 m)
  const update = ['root.visible = distance < (car.body ? DRAWN_M : 310) && !v.taken;', 'if (!root.visible) return;', 'lamps.update(v.braking, c.speed, dt);'].map((line) => view.indexOf(line));
  assert.ok(update.every((at, i) => at > 0 && (i === 0 || at > update[i - 1])), `traffic-view.js update: ${update.join(' ')}`);
  // -- the levels and the lens (fleet.js adopt), in their order
  const adopt = [
    'level: { tail: lampWeather.tail, brake: 0 },',
    'update(braking, speed, dt) {',
    'const target = fleetTargets({ speed, braking, weather: lampWeather });',
    'car.level.tail = filament(car.level.tail, target.tail, step);',
    'car.level.brake = filament(car.level.brake, target.brake, step);',
    'const e = stopTail(car.level.tail, car.level.brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);',
    'mat.emissiveIntensity = e;',
  ].map((line) => fleet.indexOf(line));
  assert.ok(adopt.every((at, i) => at > 0 && (i === 0 || at > adopt[i - 1])), `fleet.js adopt: ${adopt.join(' ')}`);
  const mine = [
    'const lampWeather = weatherLamps(DRIVE_WEATHER);',
    'const standLamps = () => { lamps = traffic ? traffic.vehicles.map(() => ({ tail: lampWeather.tail, brake: 0 })) : []; };',
    'function stepLamps() {',
    'if (!(Math.hypot(car.x - c.x, car.z - c.z) < TRAFFIC_VIEW.drawM) || v.taken) return;',
    'const target = fleetTargets({ speed: c.speed, braking: v.braking, weather: lampWeather }), level = lamps[i];',
    'level.tail = filament(level.tail, target.tail, DT);',
    'level.brake = filament(level.brake, target.brake, DT);',
    'const lampGlow = (i) => stopTail(lamps[i].tail, lamps[i].brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);',
  ].map((line) => core.indexOf(line));
  assert.ok(mine.every((at, i) => at > 0 && (i === 0 || at > mine[i - 1])), `the core's lamps (${mine})`);
  assert.equal(TRAFFIC_VIEW.drawM, 310);
  // (the lamps after the traffic moved, as the game's frame draws after its ticks; dark again on a new drive)
  const lampOrder = ['traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());',
    'if (crossings) crossings.step(car, traffic.vehicles, tick + 1, streetClosed);', 'stepRails(contacts);', 'stepCable();',
    "// (traffic-view.js update: each drawn car's lamps, after the cars moved)\n    stepLamps();"].map((line) => core.indexOf(line));
  assert.ok(lampOrder.every((at, i) => at > 0 && (i === 0 || (at > lampOrder[i - 1] && at - lampOrder[i - 1] < 900))), `the lamps after the traffic (${lampOrder})`);
  assert.ok(core.includes('traffic?.reset();\n    standLamps();'));
  assert.ok(core.includes('lamps: { tail: TRAFFIC_LAMPS.tail, full: FLEET_EMISSIVE.brake },'));
  // -- the weather: the game sets its lamps for the weather it shows, and the scene is exported in DRIVE_WEATHER
  assert.ok(cab.includes('const w = setLampWeather(id);'));
  assert.ok(Object.hasOwn(WEATHER_LAMPS, DRIVE_WEATHER), `conditions.mjs has no lamps for ${DRIVE_WEATHER}`);
  assert.ok(tool.includes('const preset = await skyDay(DRIVE_WEATHER);') && tool.includes("weather: DRIVE_WEATHER, source: 'waterfront/art/presets.js with look/day.js applyDay"));
  assert.ok(FLEET_EMISSIVE.brake > FLEET_EMISSIVE.tail && FLEET_EMISSIVE.tail > 0);
});

test('the race\'s cabs still light their lamps as race/index.js, vehicle.js and taxi-lighting/index.js do, in the weather the scene is exported in', async () => {
  const { RIVAL_LAMPS, RIVAL_LAMP_FIELDS, DRIVE_WEATHER } = await import('../core/drive-core.mjs');
  const { CAB_WEATHER } = await import('../tools/capture-game-cabs.mjs');
  const { WEATHER_LAMPS } = await import('../../waterfront/taxi-lighting/conditions.mjs');
  const race = read('waterfront/race/index.js'), field = read('waterfront/race/field-game.js'), vehicle = read('waterfront/vehicle.js'), cab = read('waterfront/taxi-lighting/index.js');
  const core = read('visionos/core/drive-core.mjs'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveFields.swift'), app = read('visionos/FogCityVision/Sources/DriveSession.swift');
  // -- the brake each view is handed: the field's in fieldPoses, Dax's by his own view (the trailer's pinned wreck aside)
  assert.ok(race.includes("braking: state.phase !== 'racing' || (it.d.lastBrake ?? 0) > .1,"));
  assert.ok(race.includes("view.update(pose, pinned?.susp ?? dax.susp ?? springs(pose), dt, !pinned && (state.phase !== 'racing' || (dax.lastBrake ?? 0) > .1), 0);"));
  // (a car let loose after the race is placed by loose-cars.mjs, `placed`: the headset ends the field with the race, the README's gap list)
  assert.ok(field.includes('if (on && !it.placed) c.view.update(p, it.susp ?? springs?.(p), dt, it.braking, 0);'));
  // (a tiered street car's view takes no brake: only the cabs light lamps)
  assert.ok(field.includes('    update(c, susp) {\n      placeVehicle(chassis, body, c, susp, vehicleSurface);\n    },'));
  assert.ok(read('waterfront/race/rival-driver.mjs').includes('lastBrake: input.brake ?? 0 };'));
  assert.equal(RIVAL_LAMPS.lastBrake, 0.1);
  // -- the cab hands it to its lighting each frame; the levels (index.js), in their order
  assert.ok(vehicle.includes('lighting.update(c, brake, dt);'));
  const update = [
    "const hasLedBanks = meshes.some(mesh => mesh.material.name === 'light_stop_cells');",
    'const level = { tail: lampWeather.tail, brake: 0, reverse: 0, sign: lampWeather.sign };',
    'update(c, brake, dt) {',
    'const target = cabTargets({ speed: c.speed, brake, weather: lampWeather, hired: readSeated(dt) });',
    "for (const k of ['tail', 'brake', 'reverse', 'sign']) {",
    "level[k] = hasLedBanks && k === 'brake' && dt > 0 ? target[k] : filament(level[k], target[k], dt);",
  ].map((line) => cab.indexOf(line));
  assert.ok(update.every((at, i) => at > 0 && (i === 0 || at > update[i - 1])), `taxi-lighting/index.js update: ${update.join(' ')}`);
  const mine = [
    'let rivalLamps = [];',
    'function stepRivalLamps() {',
    "const racing = race.state.phase === 'racing';",
    'const level = rivalLamps[i] ??= { tail: lampWeather.tail, brake: 0, reverse: 0, now: 0 };',
    'const target = cabTargets({ speed: it.d.car.speed, brake: !racing || (it.d.lastBrake ?? 0) > RIVAL_LAMPS.lastBrake, weather: lampWeather });',
    'level.now = target.brake;',
    "for (const k of ['tail', 'brake', 'reverse']) level[k] = filament(level[k], target[k], DT);",
    'return l ? [l.now, l.brake, l.reverse] : [0, 0, 0];',
  ].map((line) => core.indexOf(line));
  assert.ok(mine.every((at, i) => at > 0 && (i === 0 || at > mine[i - 1])), `the core's rival lamps (${mine})`);
  assert.deepEqual(RIVAL_LAMP_FIELDS, ['stopNow', 'stop', 'reverse']);
  // (after the race's step and the traffic's, as the game's frame draws after its ticks; dark again on a new drive)
  assert.ok(core.includes('    stepLamps();\n    // (and the race\'s cars\' lamps, as race/index.js\'s frame hands each view its brake)\n    stepRivalLamps();'));
  assert.ok(core.includes('    standLamps();\n    rivalLamps = [];'));
  // -- a lens's glow: on the clear afternoon the tail lamps are off, so index.js apply() lights each
  // lens by its lamp's level alone (the capture checks the line through dark, a part and full)
  assert.equal(CAB_WEATHER, DRIVE_WEATHER);
  assert.equal(WEATHER_LAMPS[DRIVE_WEATHER].tail, 0);
  assert.ok(cab.includes('lens.tail.material.emissiveIntensity = stopTail(level.tail, level.brake, CAB_EMISSIVE.tail, CAB_EMISSIVE.brake);'));
  // -- the kit picks the level as index.js does (an LED bank its target), and the app lights each lens by it
  assert.ok(kit.includes('case "brake": level = led ? stopNow : stop'));
  assert.ok(kit.includes('case "reverse": level = reverse'));
  assert.ok(app.includes('let glow = TrafficLamps.shown(lens.shown, now: lamps.glow(lens.lens, led: car.led), full: full)'));
});

test('the nearest kerb cars are still chosen, fitted, placed and painted whole as street-life/index.js and real-cars.js draw them', async () => {
  const { KERB_WHOLE } = await import('../core/drive-core.mjs');
  const life = read('waterfront/street-life/index.js'), real = read('waterfront/street-life/real-cars.js'), zone = read('waterfront/marina-boulevard/car-zone.mjs');
  const core = read('visionos/core/drive-core.mjs'), tool = read('visionos/tools/export-scene.mjs');
  // -- the numbers the game keeps inline (the exported ones are compared in kerb-whole.spec-node.mjs)
  assert.ok(life.includes(`const REFRESH_M = ${KERB_WHOLE.stepM}, REFRESH = { m: REFRESH_M, cos: ${String(KERB_WHOLE.turn).replace(/^0\./, '.')} },`), 'how far the camera moves or turns before the choice is made again');
  // (while the page loads, `settling`, the game chooses again at every half metre: the headset's drive starts loaded)
  assert.ok(life.includes('const step = phase.settling ? REFRESH_SETTLING : REFRESH;'));
  assert.ok(life.includes('if (dirty || Math.hypot(p.x - lastX, p.y - lastY, p.z - lastZ) > step.m || dir.dot(lastDir) < step.cos) {'), 'or how far it turns');
  assert.ok(real.includes(`const k = Math.min(${KERB_WHOLE.fit[1]}, Math.max(${KERB_WHOLE.fit[0]}, (2 * c.half) / rec.length));`), 'the fit to the parking space');
  assert.ok(zone.includes(`export const MARINA_CAR_ZONE = Object.freeze({ box: Object.freeze([${KERB_WHOLE.zones[0].box.join(', ')}]), range: ${KERB_WHOLE.zones[0].range}, max: ${KERB_WHOLE.zones[0].max} });`));
  // -- the choice: index.js refresh's lines, in their order
  const refresh = [
    'const zone = realCarZone(cx, cz), realNear = zone?.range ?? RANGES.realNear;',
    'if (kept(c)) continue;',
    'const d = Math.hypot(c.x - cx, c.y - cy, c.z - cz);',
    'if (d < realNear) { c.realD = d; close.push([d, c]); cars++; }',
    'close.sort((a, b) => a[0] - b[0]);',
    'const drawn = real.show(close.filter(([, c]) => !view || view.intersectsSphere(sphere.set(v.set(c.x, c.y + 0.8, c.z), c.half + 0.5))).map((o) => o[1]), zone?.max ?? REAL_CAR_MAX, (c) => c.realD);',
  ].map((line) => life.indexOf(line));
  assert.ok(refresh.every((at, i) => at > 0 && (i === 0 || at > refresh[i - 1])), `index.js refresh: ${refresh.join(' ')}`);
  // (a struck car that is whole is redrawn where it now is, and a new keep-out makes the choice again)
  assert.ok(life.includes('real.place(c);'));
  assert.ok(/keepOut\(zones = \[\]\) \{\s+kept = keepOutLookup\(zones\);[\s\S]{0,160}dirty = true;/.test(life), 'index.js keepOut makes the choice again');
  // -- which are drawn and where: real-cars.js show and compose, in their order
  const show = [
    'function compose(c, rec) {',
    "e.set((c.pitch ?? 0) - (c.rock?.pitch ?? 0), c.angle, (c.roll ?? 0) - (c.rock?.roll ?? 0), 'YXZ');",
    'm4.compose(v.set(c.x, c.y + fleetDrawLift(c.x, c.z) + rockLift(c.rock), c.z), q.setFromEuler(e), s.set(k, 1, k));',
    // (the few closest within CLOSE_M take the family's near body, `closeUp`; the headset draws every whole kerb car in the middle tier, the README's gap list)
    'show(cars, limit = REAL_CAR_MAX, distance = () => Infinity) {',
    'const most = Math.min(max, limit);',
    'if (shown >= most) break;',
    'const id = REAL_CAR_MODELS[c.type];',
    'if (!id) continue;',
    'if (mesh.userData.painted) mesh.setColorAt(i, col.setRGB(c.color[0], c.color[1], c.color[2]));',
  ].map((line) => real.indexOf(line));
  assert.ok(show.every((at, i) => at > 0 && (i === 0 || at > show[i - 1])), `real-cars.js show: ${show.join(' ')}`);
  // -- the model: the fleet's middle tier turned into the kit's frame, set on its wheels, measured
  for (const line of [
    'const toCar = new THREE.Matrix4().makeRotationY(Math.PI).multiply(new THREE.Matrix4().copy(root.matrixWorld).invert());',
    'for (const g of Object.values(geo)) if (g) { g.translate(0, -box.min.y, 0); g.computeBoundingSphere(); }',
    'return { parts: out, length: box.max.z - box.min.z, width: box.max.x - box.min.x, triangles };',
    'const merged = root.isObject3D ? mergeFleetModel(root) : close ? mergeFleetModel(root.near) : mergeFleetModel(fullDetail ? root.near : root.mid, root.near);',
    "if (name === 'paint') { paintSrc ??= mat; bake(o, toCar, white, sets.paint); return; }",
    "name: 'street-life:real-glass', color: 0x0a0d10, roughness: 0.105, metalness: 0.0, transparent: true, opacity: 0.48,",
  ]) assert.ok(real.includes(line), line);
  // -- the core's own lines
  const mine = [
    'function kerbWholeView(force = false) {',
    'const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);',
    'if (!force && wholeAt && Math.hypot(car.x - wholeAt.x, car.y - wholeAt.y, car.z - wholeAt.z) <= KERB_WHOLE.stepM',
    '&& fx * wholeAt.fx + fz * wholeAt.fz >= KERB_WHOLE.turn) return;',
    'const zone = KERB_WHOLE.zones.find((o) => car.x >= o.box[0] && car.x <= o.box[2] && car.z >= o.box[1] && car.z <= o.box[3]) ?? null;',
    'const range = zone?.range ?? KERB_WHOLE.rangeM, max = zone?.max ?? KERB_WHOLE.max;',
    'for (const c of kerbNear(car.x, car.z, range)) {',
    'const d = Math.hypot(c.x - car.x, c.y - car.y, c.z - car.z);',
    'if (d < range && KERB_WHOLE.models[c.type]) close.push({ i: kerbOrder.get(c), d, behind: (c.x - car.x) * fx + (c.z - car.z) * fz < -c.half });',
    'close.sort((a, b) => a.behind - b.behind || a.d - b.d || a.i - b.i);',
    'const now = new Set(close.slice(0, max).map((o) => o.i));',
  ].map((line) => core.indexOf(line));
  assert.ok(mine.every((at, i) => at > 0 && (i === 0 || at > mine[i - 1])), `the core's choice of whole cars (${mine})`);
  // (the game's zone test, which the core's `find` repeats)
  assert.ok(real.includes('for (const zone of REAL_CAR_ZONES) if (x >= zone.box[0] && x <= zone.box[2] && z >= zone.box[1] && z <= zone.box[3]) return zone;'));
  // (said with the other views: at a new drive, at the race's grid, and after every tick)
  assert.ok(core.includes('if (view) { parkedView(true); kerbView(); kerbWholeView(true); coneView(); }'));
  assert.ok(core.includes('parkedView(true);\n    kerbView();\n    kerbWholeView(true);\n    coneView();'));
  assert.ok(core.includes('parkedView();\n    kerbWholeView();\n    return frame();'));
  // -- the exporter: a body's model is its family's file in the parked finish, with the model's own size
  for (const line of [
    'for (const [type, id] of Object.entries(KERB_WHOLE.models).sort(([a], [b]) => (a < b ? -1 : 1))) {',
    'const { node, tail, box, shades, ...whole } = await wholeCar(PARKED_MODELS.sources(id).mid);',
    'box: { length: round(high[2] - low[2], 4), width: round(high[0] - low[0], 4), low: round(low[1], 4) },',
  ]) assert.ok(tool.includes(line), line);
});

test('the people on the pavements are still made, stepped, given way to and told from the road as main.js and promenade/index.js do', async () => {
  const core = read('visionos/core/drive-core.mjs'), people = read('visionos/core/people.mjs');
  const crowd = read('waterfront/promenade/crowd.mjs'), index = read('waterfront/promenade/index.js'), places = read('waterfront/promenade/places.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  // -- made as the page makes them: the lines visionos/tools/game-crowd.mjs follows, part for part
  const { CROWD_MAIN_LINES, CROWD_INDEX_LINES } = await import('../tools/game-crowd.mjs');
  for (const line of CROWD_MAIN_LINES) assert.ok(squash(main).includes(squash(line)), line);
  for (const line of CROWD_INDEX_LINES) assert.ok(squash(index).includes(squash(line)), line.slice(0, 80));
  // -- what the crowd's state holds by reference, and each track: what people.mjs puts back
  assert.ok(crowd.includes('const surface=makeSurface(world,curbs,options.curbTop,options.apronHeight,options.deckHeight);'), 'the surface');
  assert.ok(crowd.includes('const f=makeFrame(route,area.s[0]-30,area.s[1]+30,side);'), 'a track\'s frame');
  const { FRAME_MARGIN_M } = await import('../core/people.mjs');
  assert.equal(FRAME_MARGIN_M, 30);
  assert.ok(crowd.includes("tracks.push({id:tracks.length,area:area.id,kind:'strip',side,frame:f,runs,obstacles,band:()=>band,base:JUNCTION_TOP});"), 'a strip\'s one band');
  assert.ok(crowd.includes('const band=(s)=>bands[Math.max(0,Math.min(bands.length-1,Math.round(s)-Math.ceil(p0)))]??[STRIP_WIDTH+.9,STRIP_WIDTH+3.3];'), 'a plaza\'s band by the metre');
  assert.ok(people.includes('return (s) => table[Math.max(0, Math.min(table.length - 1, Math.round(s) - from))];'));
  assert.ok(people.includes('frames.set(key, makeFrame(route, area.s[0] - FRAME_MARGIN_M, area.s[1] + FRAME_MARGIN_M, side));'));
  // (the surface under them: places.mjs makeSurface over the kerbs, the stones' tops, the apron and the decks)
  assert.ok(places.includes('export function makeSurface(world,curbs,curbTop,apronHeight,deckHeight){'));
  assert.ok(people.includes('const surface = makeSurface(crowdWorld, composite, curbTop, forecourt.height, deckAt);'));
  assert.ok(people.includes('const curbTop = stoneTop(curbs.segments);'));
  assert.ok(people.includes('const forecourt = createForecourt(curbs, (x, z) => meshGroundHeight(world, x, z), curbTop);'));
  // (a deck's top counts as kerb: main.js `curbs`, less the Presidio's and the harbour's, which the exporter finds out of reach)
  assert.ok(squash(main).includes('const deck = wheelDeck(x, z); return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);'));
  assert.ok(people.includes('return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);'));
  // (since Dec 30 the stone a body knocked over lies on, #894: the side streets' kerb stone and the paving behind each drawn strip,
  // of main.js's curbs (the stream and roadside.js's backTop, kept by the harbour's wrapCurbs), which the drive makes as roadside.js
  // does (drive-core.mjs crowdStoneTop and sidewalkBacks; people.spec-node.mjs holds it to the page's at every point by the pavements);
  // and the walker's nudge, which only main.js's crowd parting calls)
  assert.ok(crowd.includes('state.stoneTop=curbs?.stream?.stoneTop||curbs?.backTop?(x,z)=>{const a=curbs.stream?.stoneTop?.(x,z)??null,b=curbs.backTop?.(x,z)??null;return a==null?b:b==null?a:Math.max(a,b);}:null;'));
  assert.ok(crowd.includes('export function fallFloor(state,x,z,base=0){return onStone(state,x,z,state.surface(x,z,base<ROAD_TOP&&state.onRoad?.(x,z)?ROAD_TOP:base));}'));
  assert.ok(crowd.includes('function onStone(state,x,z,floor){const top=state.stoneTop?.(x,z);return top!=null&&top>floor?top:floor;}'));
  assert.ok(crowd.includes('state.nudge=(w,dx,dz)=>{'));
  assert.ok(squash(main).includes('const partShift = (p, dx, dz) => Boolean(promenade?.state.nudge && isCrowd(p) && promenade.state.nudge(p, dx, dz));'));
  const roadside = read('waterfront/roadside.js');
  let backsFrom = 0;
  for (const line of ['const backs = createSidewalkBacks(world, openGround(roads, (x, z) => inGoldenGatePark(x, z) || inPanhandle(x, z)), path);',
    'function add(geometry, segments) {', 'const back = backs.add(segments);',
    'const drawn=(segments)=>{const all=withEndRamps(segments,seg=>ferry.has(seg));return add(curbGeometry(all),all);};', 'drawn(routeCurbs.segments);',
    'return chunk.segments.length ? drawn(chunk.segments) : null;', 'backs.remove(mesh.userData.sidewalkBack);',
    'return { ...routeCurbs, contact: stream.contactWith(routeCurbs.contact), stream, backTop: backs.height,']) {
    const at = roadside.indexOf(line, backsFrom);
    assert.ok(at >= 0, 'roadside.js (the sidewalks\' backs): ' + line);
    backsFrom = at + line.length;
  }
  assert.ok(squash(main).includes("{ aged: !low && params.get('roadWear') !== '0', path: trailEdge(bikeTrail, bikeSections, (x, z) => harborGrade.drawnGround(x, z) > ground(x, z) + 0.1) },"));
  assert.ok(read('waterfront/harbor-grade/index.js').includes('return { ...curbView, contact: (x, z) => surfaces.contact(x, z) || curbView.contact(x, z) };'));
  assert.ok(read('waterfront/harbor-grade/index.js').includes('drawnGround: surfaces.drawnGround,'));
  for (const line of ['const crowdStoneTop = (x, z) => { const a = sides?.stoneTop?.(x, z) ?? null, b = sidewalkBacks()?.height(x, z) ?? null; return a == null ? b : b == null ? a : Math.max(a, b); };',
    "backs = createSidewalkBacks(world, openGround(streets, (x, z) => inGoldenGatePark(x, z) || inPanhandle(x, z)), trailLife ? trailEdge(trailLife.trail, trailLife.sections, paved) : undefined);",
    'const paved = harbor?.drawnGround ? (x, z) => harbor.drawnGround(x, z) > ground(x, z) + 0.1 : () => false;',
    'backs.add(withEndRamps(curbs.segments, (seg) => ferry.has(seg)));',
    'for (const chunk of live) if (chunk.segments.length && !backHandles.has(chunk)) backHandles.set(chunk, backs.add(withEndRamps(chunk.segments, (seg) => ferry.has(seg))).handle);',
    'for (const [chunk, handle] of backHandles) if (!live.has(chunk)) { backs.remove(handle); backHandles.delete(chunk); }',
    'stoneTop: crowdStoneTop,', 'if (people) sidewalkBacks();']) assert.ok(core.includes(line), line);
  assert.ok(people.includes('const held = { surface, route, world: crowdWorld, curbs: composite, traffic, standing, onRoad, stoneTop: stoneTopAt, nudge };'));
  // -- the kerbs a walker asks about (crowd.mjs stripEnds), which people.mjs quickContact answers
  // from small cells: the game's own cells, how a strip is put in them and how far a strip reaches
  const kerbs = read('waterfront/embarcadero/curbs.mjs'), stone = read('waterfront/curbs.mjs');
  // (crowd.mjs raised: whether a grid point of a strip's frame is raised kerb, asked once and kept)
  assert.ok(crowd.includes('up=state.curbs.contact(tmp2.x,tmp2.z)>=.1;'));
  assert.ok(core.includes('const curbs = context?.curbs ?? trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });'));
  assert.ok(kerbs.includes('const reach=seg.width+.12;\n    insertCurbCell(grid, [Math.min(a.x, b.x) - reach, Math.min(a.z, b.z) - reach, Math.max(a.x, b.x) + reach, Math.max(a.z, b.z) + reach], seg);'), 'a strip\'s cells');
  assert.ok(kerbs.includes('contact: (x, z) => binHeight(grid.get(curbCellKey(x, z)), x, z),'), 'the kerbs\' contact');
  assert.ok(stone.includes('for(let x=Math.floor(box[0]/CELL);x<=Math.floor(box[2]/CELL);x++)\n    for(let z=Math.floor(box[1]/CELL);z<=Math.floor(box[3]/CELL);z++){'));
  assert.ok(stone.includes("export const curbCellKey=(x,z)=>Math.floor(x/CELL)+','+Math.floor(z/CELL);"));
  assert.ok(stone.includes('const along=((x-a.x)*dx+(z-a.z)*dz)/(len*len);\n  if(along<-.012||along>1.012)return 0;'), 'a strip\'s ends');
  assert.ok(stone.includes('const nx=a.nx+(b.nx-a.nx)*along,nz=a.nz+(b.nz-a.nz)*along;\n  const across=(x-a.x-dx*along)*nx+(z-a.z-dz*along)*nz;\n  if(across<-.12||across>seg.width+.12)return 0;'), 'a strip\'s faces');
  const { CURB_BEVEL, CURB_ALONG_SLACK, CURB_CELL } = await import('../../waterfront/curbs.mjs');
  assert.deepEqual([CURB_BEVEL, CURB_ALONG_SLACK, CURB_CELL], [0.12, 0.012, 16]);
  assert.ok(people.includes('const reach = seg.width + CURB_BEVEL;'));
  // (a piece wholly on a strip's top answers CURB_HEIGHT at once: the top is where segmentHeight's
  // edge is 1, no strip is higher, and the bin's answer is the highest of its strips)
  assert.ok(stone.includes('const edge=Math.min(1,(across+.12)/.24,(seg.width+.12-across)/.24);\n  return CURB_HEIGHT*Math.max(0,edge);'), 'a strip\'s top');
  assert.ok(stone.includes('let best=0;\n  if(bin)for(const seg of bin)best=Math.max(best,segmentHeight(seg,x,z));\n  return best;'), 'a bin\'s highest strip');
  assert.ok(people.includes('return q0 * Math.min(la, lb) >= CURB_BEVEL + TOP_MARGIN_M && q1 * Math.max(la, lb) <= seg.width - CURB_BEVEL - TOP_MARGIN_M;'));
  assert.ok(people.includes('const kerb = whole ? curbs.contact : quickContact(curbs.segments);'));
  // -- stepped once a tick, after the traffic, with no fare, the door shut and the F line's riders
  // the only others on foot (main.js `guests`: the rest walk elsewhere in the city)
  const order = [
    'traffic.update(contacts, car, simTick, movingPeople, [], peopleNear, streetViewer);',
    // (with the park life's on-demand visitors, which the headset does not place, and no player on foot)
    'promenade?.step(car,riding && fare ? {...fare, phase:\'paused\'} : fare,door.fraction,cab.boardPoint,parkLifeCode ? guests.concat(parkLifeCode.eventVisitors()) : guests,empty && Math.abs(car.speed) > 1 ? null : walking.player);',
  ].map((line) => main.indexOf(line));
  assert.ok(order[0] > 0 && order[1] > order[0], `main.js step: ${order.join(' ')}`);
  assert.ok(index.includes('step(car,fare,doorFraction,boardPoint,otherPeople,player){\n      walker=player;\n      stepCrowd(state,car,fare,doorFraction,boardPoint,otherPeople,player);'));
  assert.ok(crowd.includes('export function stepCrowd(state,car,fare=null,doorFraction=1,boardPoint,guests=[],player=null){'));
  // (the door at rest: passenger-door.mjs starts and resets its fraction at 0)
  assert.ok(read('waterfront/passenger-door.mjs').includes('let fraction = 0, previousTime = 0, previousMode = null;'));
  const from = core.indexOf('function advance(raw, driver, auto = false) {');
  const own = [
    'traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());',
    'stepLamps();',
    'stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);',
    'tick++;\n    speedHistory.push(car.speed);',
  ].map((line) => core.indexOf(line, from));
  assert.ok(from > 0 && own[0] > from && own.every((at, i) => i === 0 || at > own[i - 1]), `drive-core.mjs advance: ${own.join(' ')}`);
  // -- who is crossing: the crowd's own list as its last tick left it, read before this tick's step
  assert.ok(main.includes('const movingPeople = crossings ? crossings.crossing.concat(promenade.state.crossing) : [];'));
  assert.ok(crowd.includes("state.crossing=active.filter(w=>w.mode==='cross'&&w.crossing?.len>2);"));
  assert.ok(core.includes('const crossing = () => (!crowd ? NO_ONE : crossings ? crossings.crossing.concat(crowd.crossing) : crowd.crossing);'));
  assert.ok(core.includes('const movingNow = moving();'));
  // -- a new drive: the state made anew, with the drive's own traffic for the crowd to watch
  assert.ok(core.includes('crowd = people && (peopleRace || !racing) ? people.fresh(traffic?.vehicles ?? [], (at) => [...(fleet ? fleet.nearby(at) : []), ...kerbNearby(at)]) : null;'));
  assert.ok(squash(main).includes('roadside: street, traffic: traffic.vehicles,'));
  // -- the car is never stopped by a walker: only the player on foot meets them (main.js createOnFoot's lookup)
  const near = main.slice(main.indexOf('function nearbyObjects(point, onFoot = false) {'), main.indexOf('/** False for a person who is a robot now'));
  assert.ok(near.length > 400 && !near.includes('state.people'), 'nearbyObjects has no promenade people');
  assert.ok(main.includes('walking.space.circles = (at) => [...bodiesNear(at), ...nearbyObjects(at, true).filter((o) => o.person), ...(promenade?.state.people ?? []).concat(guests).filter((p) => Math.abs(p.x - at.x) < 7'));
  // (main.js since Jan 1: everyone on foot within 14 m, everyoneBy: the kerb cars' walkers and the sidewalks', the guests, the
  // others, the fare's rider at the kerb and the parks' members within 20 m; a person in the game's form, else a 0.35 m circle)
  for (const line of [
    'const near = streetWalkers ? streetWalkers.nearby(p) : [];',
    'const by = (w) => Math.abs(w.x - p.x) < 14 && Math.abs(w.z - p.z) < 14;',
    'const passenger = crowd?.passenger?.visible ? [crowd.passenger] : null;',
    'const members = parkLife ? parkLife.standing().filter((w) => Math.hypot(w.x - p.x, w.z - p.z) <= 20) : null;',
    'for (const some of [crowd ? crowd.people : null, guests(), crowd ? crowd.others : null, passenger, members]) {',
    'if (some) for (const w of some) if (by(w)) near.push(w.person ? w : { x: w.x, z: w.z, r: .35, person: true });',
  ]) assert.ok(core.includes(line), `drive-core.mjs peopleNear: ${line}`);
  // -- the wait the cab's frame carries
  const { WAITS } = await import('../core/drive-core.mjs');
  assert.deepEqual({ ...WAITS }, { signal: 1, stop: 2, traffic: 3, crosswalk: 4 });
});

test('the people\'s figures are still picked, listed, paced, placed and coloured as promenade/view.js and the humanoid figure\'s own code do', async () => {
  const view = read('waterfront/promenade/view.js'), core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const has = (text, line, what = line) => assert.ok(squash(text).includes(squash(line)), what.slice(0, 120));
  // -- each one's look: the lines visionos/tools/game-figures.mjs follows (view.js keeps lookOf in its page code)
  const { VIEW_LINES, FIGURE_CLIPS, FIGURE_MATERIAL, figureMeta } = await import('../tools/game-figures.mjs');
  for (const line of VIEW_LINES) has(view, line);
  // -- who is listed, the nearest first, and which figure each gets
  const { PEOPLE_VIEW, PEOPLE_CLIPS, PEOPLE_MOVING, PEOPLE_JOG, PEOPLE_ROW } = await import('../core/drive-core.mjs');
  has(view, 'export const LOD0_M=70,FAR_M=175;');
  has(view, 'const LOD0_CAP=56,LOD1_CAP=170;');
  assert.deepEqual(JSON.parse(JSON.stringify(PEOPLE_VIEW)), { lod0M: 70, farM: 175, caps: [56, 170] });
  // (a robot, robot-uprising/, is drawn by its own robot body: the headset has none, the guns that make them are the website's)
  has(view, 'for(const w of people)if(!w.onFare&&Math.abs(w.x-cx)<FAR_M&&Math.abs(w.z-cz)<FAR_M&&!robots?.has(w.id))consider(w);');
  has(view, 'const dx=w.x-cx,dz=w.z-cz,d=Math.hypot(dx,dz);if(d>FAR_M)return;');
  has(view, 'const reachOf=(o)=>o.w.robot?o.d*.4:o.d;');
  has(view, 'list.sort((a,b)=>(a.w===pas?-1:b.w===pas?1:0)||(b.w.fall?.points?1:0)-(a.w.fall?.points?1:0)||reachOf(a)-reachOf(b)||a.w.id-b.w.id);');
  // (the detailed tier counts the close ones, `close`; with the detailed figure loaded, as the headset's always is, each close one is drawn in it)
  has(view, 'const isClose=d<LOD0_M&&close<LOD0_CAP;\n      const look=lookOf(w),mesh=isClose&&lod0?lod0:n1<LOD1_CAP?lod1:null;\n      if(!mesh)continue;\n      const i=mesh===lod1?n1++:n0++;');
  has(core, 'if (w.onFare || !(Math.abs(w.x - cx) < far) || !(Math.abs(w.z - cz) < far)) return;');
  has(core, 'const d = Math.hypot(w.x - cx, w.z - cz);\n      if (d > far) return;');
  has(core, 'list.sort((a, b) => (b.w.fall?.points ? 1 : 0) - (a.w.fall?.points ? 1 : 0) || a.d - b.d || a.w.id - b.w.id);');
  has(core, 'const tier = d < PEOPLE_VIEW.lod0M && n0 < PEOPLE_VIEW.caps[0] ? 0 : n1 < PEOPLE_VIEW.caps[1] ? 1 : -1;\n      if (tier < 0) continue;\n      if (tier === 0) n0++; else n1++;');
  // -- where each is drawn: on the surface, a hop up and a leap aside as the view draws them
  has(view, 'const y=(w.y!==undefined&&!w.fall&&w.sunk===undefined&&d<LOD0_M?standingY(w.y,surface(w.x,w.z,w.base)):w.y??surface(w.x,w.z,w.base))+(w.dodge?.hop??0)+(w.thrill?cheerHop(w,state.tick):0);');
  has(view, 'export const LOD0_M=70,FAR_M=175;');
  has(core, 'if (y !== undefined && !w.fall && w.sunk === undefined && d < PEOPLE_VIEW.lod0M) return standingY(y, crowd.surface(w.x, w.z, w.base));');
  has(core, 'const cheered = (w) => (w.thrill ? cheerHop(w, crowd.tick) : 0);');
  has(view, 'leapDrawOffset(w.dodge,0,offset);\n      const x=w.x+offset.x,z=w.z+offset.z;');
  has(core, 'else { y = crowd.surface(w.x, w.z, w.base); if (!rider) stood[index] = { x: w.x, z: w.z, base: w.base, y }; }');
  // (a fare's rider: listed when the view shows them, and first)
  has(view, 'if(pas?.visible)consider(pas);');
  has(core, 'if (pas?.visible && Math.hypot(pas.x - cx, pas.z - cz) <= far) list.unshift({ w: pas, d: Math.hypot(pas.x - cx, pas.z - cz), index: lookOf(pas.id), rider: true });');
  has(core, 'leapDrawOffset(w.dodge, 0, leap);');
  has(core, 'w.x + leap.x, y + (w.dodge?.hop ?? 0) + cheered(w), w.z + leap.z, w.heading);');
  has(core, "import { leapDrawOffset } from '../../src/render/human-motion.ts';", 'the game\'s own leap offset');
  // -- what each plays and at what pace
  has(view, 'const speed=w.dodge?Math.hypot(w.dodge.vx,w.dodge.vz):w.groundSpeed??w.v??0;');
  has(view, 'const moving=speed>.2;\n      const clip=moving?walk:w.chat?talk:idle;\n      const startTime=moving?time-stepStride(look,w.jog&&speed>=1.85?speed*.6:speed,dt,walkMps,walkDuration):-look.phase;');
  has(core, 'const speed = w.dodge ? Math.hypot(w.dodge.vx, w.dodge.vz) : w.groundSpeed ?? w.v ?? 0;\n      const moving = speed > PEOPLE_MOVING;');
  has(core, 'out.push(index, tier, moving ? PEOPLE_CLIPS.walk : w.chat ? PEOPLE_CLIPS.talk : PEOPLE_CLIPS.idle,\n        moving ? (w.jog && speed >= PEOPLE_JOG.from ? speed * PEOPLE_JOG.share : speed) : 0,');
  assert.equal(PEOPLE_MOVING, 0.2);
  assert.deepEqual({ ...PEOPLE_JOG }, { from: 1.85, share: 0.6 });
  assert.deepEqual(FIGURE_CLIPS.map((name) => PEOPLE_CLIPS[name]), [0, 1, 2], 'the clips in the order the figure file stores them');
  assert.deepEqual([...PEOPLE_ROW], ['index', 'tier', 'clip', 'speed', 'x', 'y', 'z', 'heading']);
  // (the clips the view plays on these figures all come round again: the kit's frame rule is the looping one)
  const figure = figureMeta();
  for (const name of FIGURE_CLIPS) assert.equal(figure.clip(name).loop, true, name);
  // -- the walk's pace and a clip's frame, mirrored in Swift (FigureGait, FigureClock)
  const swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/People.swift');
  has(read('waterfront/promenade/gait.mjs'), 'export function stepStride(look, speed, dt, walkMps, duration) {\n  const rate = Math.min(2.2, speed / (walkMps * look.height));\n  look.stride = ((look.stride ?? look.phase) + dt * rate) % duration;\n  return look.stride;\n}');
  has(swift, 'public static let topRate = 2.2');
  has(swift, 'let rate = min(topRate, speed / (walk.mps * height))\n        return (stride + dt * rate).truncatingRemainder(dividingBy: walk.duration)');
  has(swift, 'strides = looks.map { $0?.phase ?? 0 }', 'a stride starts at the look\'s phase');
  has(read('assets/blender/runtime/humanoid-vat.ts'), 'const n = clip.frameCount;\n  const elapsed = Math.max(timeS, 0) * clip.fps;\n  const f = clip.loop ? elapsed % n : Math.min(elapsed, n - 1);\n  const i0 = Math.floor(f);\n  const i1 = clip.loop ? (i0 + 1) % n : Math.min(i0 + 1, n - 1);\n  return { f0: clip.startFrame + i0, f1: clip.startFrame + i1, t: f - i0 };');
  has(swift, 'let elapsed = max(time, 0) * fps\n        let f = elapsed.truncatingRemainder(dividingBy: Double(count))\n        let i0 = min(max(Int(f.rounded(.down)), 0), count - 1)\n        return (i0, (i0 + 1) % count, f - Double(i0))');
  // (view.js: `time+=dt` a drawn frame; a walker's clip time is their stride, anyone else's the view's time from their phase)
  has(view, 'time+=dt;\n    for(const v of vats)v.vat.uniforms.vatTime.value=time;');
  has(swift, 'self.dt = step\n        time += step');
  has(swift, 'return FigureGait.pose(of: clip.frames, fps: clip.fps, at: next)');
  has(swift, 'return FigureGait.pose(of: clip.frames, fps: clip.fps, at: time + look.phase)');
  // -- a full figure between two stored frames, as the shader blends them (FigureFile.blend, PeopleFigures)
  const shader = read('assets/blender/runtime/humanoid-vat-three.ts');
  has(shader, 'vec3 vatP = mix(texelFetch(vatPos, vatTexel(vatF0), 0).xyz, texelFetch(vatPos, vatTexel(vatF1), 0).xyz, vatA);');
  has(shader, 'if (dot(vatQ0, vatQ1) < 0.0) vatQ1 = -vatQ1;\nvec4 vatQ = normalize(mix(vatQ0, vatQ1, vatA));');
  has(swift, 'let mixed: SIMD3<Float> = p0 + (p1 - p0) * share\n                let position: SIMD3<Float> = low + mixed * step');
  has(swift, 'let turned: SIMD3<Float> = u0 + (u1 - u0) * share');
  const figuresApp = read('visionos/FogCityVision/Sources/PeopleFigures.swift');
  has(figuresApp, 'if blending, lod == 0 {', 'the full figures (the game\'s near tier) are blended');
  has(figuresApp, 'let pose = clock.pose(of: person)');
  has(figuresApp, 'written = file.blend(lod: blend.lod, shape: shape, from: f0, to: f1, share: t, into: vertices)');
  has(figuresApp, 'let frame = builder.file.frame(clip: person.clip, at: pose.nearest)');
  // -- placed and scaled as the view's instance matrix, on a shadow where the view draws one
  has(view, 'o3.position.set(x,y,z);o3.rotation.set(0,-w.heading,0);o3.scale.setScalar(look.height);o3.updateMatrix();mesh.setMatrixAt(i,o3.matrix);\n      if(isClose){close++;if(!isNear)shadows.add(x,y+(w.sunk??0),z,w.heading,.6,.48);}');
  has(swift, 'let turn = simd_quatf(angle: Float(-heading), axis: SIMD3<Float>(0, 1, 0))');
  const app = read('visionos/FogCityVision/Sources/PeopleFigures.swift');
  has(app, 'drawn.entity.transform = Transform(matrix: person.matrix(height: look.height))');
  has(app, 'drawn.entity.components.set(GroundingShadowComponent(castsShadow: person.tier == 0))');
  // -- the figure's finish and its colours: a palette row read unblended, a texel a slot, sRGB
  const three = read('assets/blender/runtime/humanoid-vat-three.ts');
  has(three, 'const material = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });');
  assert.deepEqual({ ...FIGURE_MATERIAL }, { roughness: 0.8, metallic: 0 });
  has(three, 'const pal = nearest(new THREE.DataTexture(pdata, meta.slots.length, palette.rows.length, THREE.RGBAFormat, THREE.UnsignedByteType));\n  pal.colorSpace = THREE.SRGBColorSpace;');
  has(three, 't.magFilter = THREE.NearestFilter;\n  t.minFilter = THREE.NearestFilter;\n  t.generateMipmaps = false;');
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/FCMeshRealityKit.swift');
  const builder = kit.slice(kit.indexOf('public final class FigureBuilder {'));
  assert.ok(builder.length > 2000, 'FigureBuilder');
  has(builder, 'let resource = try? TextureResource(image: image, options: .init(semantic: .color))');
  has(builder, 'space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),');
  has(builder, 'sampler.minFilter = .nearest\n        sampler.magFilter = .nearest\n        sampler.mipFilter = .notMipmapped');
  has(swift, 'return slots(lod: lod).map { SIMD2<Float>((Float($0) + 0.5) / wide, 0.5) }', 'a vertex reads the middle of its slot\'s texel');
  // -- the people are handed to the drive only with their figures, and not beside a race unless asked
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  has(session, 'let took = (try? core.populate(people: walkers, inRace: racePeople)) ?? 0');
  has(session, 'if took > 0, shapes.isEmpty || !drawable.isSuperset(of: shapes) { _ = try? core.populate(people: "") }');
  has(session, 'people?.update(out.people, dt: running ? dt : 0)');
  has(core, 'function reset(view = true, racing = false) {');
  has(session, 'let walkers = crowd, racePeople = model.racePeople');
  has(read('visionos/FogCityVision/Sources/AppModel.swift'), 'let racePeople = UserDefaults.standard.bool(forKey: "racePeople")');
});

// ---------- the taxi shift ----------
// A fare's rules are the game's pure modules, imported. What visionos/core/fare-session.mjs and
// drive-core.mjs mirror is the glue main.js keeps inline round them, the dashboard's words
// (instruments.js, a page file) and the stop's mark (markers.js, a page file).
test('the taxi shift still books, drives, settles and words a fare as main.js, instruments.js and markers.js do', async () => {
  const session = read('visionos/core/fare-session.mjs'), core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  // (every line that has moved is named at once, at the end)
  const missed = [];
  const has = (text, line, what = line) => { if (!squash(text).includes(squash(line))) missed.push(what.slice(0, 140)); };
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const { FARES, FARE_WORDS, FARE_MARK, fareWords, TRIPS_KEY } = await import('../core/fare-session.mjs');

  // -- made once: the dispatch over the streets with the parked fleet and the kerb's standing cars, the wallet, the door
  has(main, 'const dispatch=createCityDispatch(roads,world,parked,{ standing: standingKerbCars, settled: settledKerb }), recentDropStreets=[];');
  has(main, 'const standingKerbCars = (box) => city?.streetLife?.standingCars?.(box) ?? [];');
  has(main, 'const meter=createTaximeter(store);');
  has(main, 'const door = createPassengerDoor();');
  has(session, 'const dispatch = createCityDispatch(courseStreets(host.roads, course, def), world, parked, settled ? { standing, settled } : { standing });');
  has(session, "const meter = createTaximeter(storage, () => { trips++; storage.setItem(TRIPS_KEY, String(trips)); return 'vision-' + trips; });");
  has(session, 'const door = createPassengerDoor();');
  assert.equal(TRIPS_KEY, 'fog-city-vision.trips');
  // (the wallet's own key and its ids: a trip the wallet has seen is not booked again, and with no
  // Web Locks, as in JavaScriptCore, a ride is booked at once)
  const taximeter = read('waterfront/taximeter.mjs');
  has(taximeter, "const storageKey = 'fog-city-waterfront.wallet.v2';");
  has(taximeter, 'export function createTaximeter(storage, newId = () => crypto.randomUUID()) {');
  has(taximeter, 'if (globalThis.navigator?.locks && persistent) {\n      try { await globalThis.navigator.locks.request(storageKey, credit); }\n      catch { credit(); }\n    } else credit();');
  // (the kerb cars that stand in or near a box: street-life's own lookup, with its pad and its cells)
  const life = read('waterfront/street-life/index.js');
  has(life, 'const pad = 3, i0 = Math.floor((box[0] - pad) / 20), i1 = Math.floor((box[2] + pad) / 20), j0 = Math.floor((box[1] - pad) / 20), j1 = Math.floor((box[3] + pad) / 20);');
  has(core, 'const pad = KERB.standingPadM, i0 = Math.floor((box[0] - pad) / KERB.cellM), i1 = Math.floor((box[2] + pad) / KERB.cellM), j0 = Math.floor((box[1] - pad) / KERB.cellM), j1 = Math.floor((box[3] + pad) / KERB.cellM);');
  const { KERB } = await import('../core/drive-core.mjs');
  assert.deepEqual([KERB.standingPadM, KERB.cellM], [3, 20]);

  // -- a new drive: the first ask, and nothing left of the last ride
  inOrder(main, ['door.reset();\n    promenade?.resetRide();', 'fare = null;', 'nextDispatchTick = simTick + 18;\n    recentDropStreets.length=0;\n    lastReceipt=null;\n    nearbyHail = null; pullOverArmed = false; curbDwell = 0;'], 'main.js, a new drive');
  has(main, 'let lastReceipt=null, nextDispatchTick = 0, nearbyHail = null, pullOverArmed = false, curbDwell = 0, farePadHeld = false;');
  has(session, 'let fare = null, lastReceipt = null, nextDispatchTick = (options.tick ?? 0) + FARES.firstDispatch, nearbyHail = null, pullOverArmed = false, curbDwell = 0;');
  assert.equal(FARES.firstDispatch, 18);
  has(core, 'shift = null;\n    fareNow = null;\n    run = null;\n    bumps = null;\n    playground?.reset();\n    navigation = route;');

  // -- who may be asked, and the booking
  has(main, 'const canLoad = target => clearFareStop(world, curbs, parked, target);');
  has(session, 'const canLoad = (place) => inDrive(place) && clearFareStop(world, curbs, anyParked, place);');
  has(main, "function lettingRiderOut() {\n    const state = promenade?.passenger()?.state;\n    return !fareTarget(fare) && (state === 'boarded' || state === 'exiting' || state === 'alighting');\n  }");
  has(session, "function lettingRiderOut() {\n    const state = rider()?.state;\n    return !target() && (state === 'boarded' || state === 'exiting' || state === 'alighting');\n  }");
  // (nor during a mission, which the headset does not run)
  has(main, 'function canRequestRider() {\n    return !walking.player && !riding && !doorBusy() && !fareTarget(fare) && !lettingRiderOut() && !missions()?.live?.();\n  }');
  has(session, 'const canRequestRider = () => !target() && !lettingRiderOut();');
  inOrder(main, [
    'function acceptHail(hail) {',
    'if (fareTarget(fare) || lettingRiderOut() || race.locked() || multiplayer?.racing() || autopilot) return;',
    'const sequence=meter.read().rides+1;',
    "const manual=mode==='driver', row=globalThis.__sticky?.row?.() ?? 0;",
    'let trip=dispatch.booking(car,sequence,canPlanLoad,hail,manual,recentDropStreets,row);',
    'if(!trip && hail)trip=dispatch.booking(car,sequence,canPlanLoad,null,manual,recentDropStreets,row);',
    'if(!trip && navigation===route && pos.dist<20){',
    'const next=startFare(route,pos.s,p=>canLoad(p)&&kerbFree(route,p,standingKerbCars,box=>settledKerb(box,car)),null,manual,sequence,undefined,true);',
    'if(next)trip={route,fare:next};',
    'bookTrip(trip, manual);',
  ], 'main.js acceptHail');
  inOrder(session, [
    'function acceptHail(car, hail, manual) {',
    'if (target() || lettingRiderOut()) return false;',
    'const sequence = meter.read().rides + 1;',
    'const row = host.row?.() ?? 0;',
    'let trip = dispatch.booking(car, sequence, canLoad, hail, manual, recentDropStreets, row);',
    'if (!trip && hail) trip = dispatch.booking(car, sequence, canLoad, null, manual, recentDropStreets, row);',
    'if (!trip && host.navigation() === course) {',
    'if (pos.dist < FARES.onRouteM) {',
    'const next = startFare(course, pos.s, (p) => canLoad(p) && kerbFree(course, p, standing, settled ? (box) => settled(box, car) : null), null, manual, sequence, undefined, true);',
    'if (next) trip = { route: course, fare: next };',
    'return bookTrip(trip, manual);',
  ], 'fare-session.mjs acceptHail');
  assert.equal(FARES.onRouteM, 20);
  inOrder(main, [
    'function bookTrip(trip, manual) {',
    'if (!trip) return false;',
    'changeLeg(trip.route);',
    'fare = { ...trip.fare, allowance: trip.fare.allowance + (manual ? 0 : controlSeconds(rules, trip.fare.pickup, trip.fare.drop)), streetRoute:navigation, tripId:meter.newTrip() };',
    'recentDropStreets.push(navigation.street(fare.drop.s).name);',
    'if(recentDropStreets.length>4)recentDropStreets.shift();',
    'lastReceipt=null;\n    nearbyHail = null;\n    pullOverArmed = false;\n    curbDwell = 0;',
    'return true;',
  ], 'main.js bookTrip');
  inOrder(session, [
    'function bookTrip(trip, manual) {',
    'if (!trip) return false;',
    'host.changeLeg(trip.route);',
    'fare = { ...trip.fare, allowance: trip.fare.allowance + (manual ? 0 : controlSeconds(host.rules(), trip.fare.pickup, trip.fare.drop)), streetRoute: navigation, tripId: meter.newTrip() };',
    'recentDropStreets.push(navigation.street(fare.drop.s).name);',
    'if (recentDropStreets.length > FARES.recent) recentDropStreets.shift();',
    'lastReceipt = null;\n    nearbyHail = null;\n    pullOverArmed = false;\n    curbDwell = 0;',
    'return true;',
  ], 'fare-session.mjs bookTrip');
  assert.equal(FARES.recent, 4);
  // (the streets the cab follows change with the ride: the rules read on them, the passing and the stall watch start over)
  has(main, 'function changeLeg(next) {\n    autopilot = null;\n    tourStall.reset();\n    passing.reset();\n    navigation=next;\n    rules=intersections.forRoute(next);\n    ruleState={};\n    waitingFor=null;\n    pos=next.nearest(car.x, car.z);');
  has(core, 'function changeLeg(next) {\n    guide.stall.reset();\n    guide.passing.reset();\n    navigation = next;\n    guide.rules = next === route ? courseRules : streets.intersections.forRoute(next);\n    guide.state = {};\n    guide.waitingFor = null;\n  }');
  // (the player's own asks: E, and the fare button with a ride in hand)
  // (E or the controller's X: with a ride in hand the same press lets the rider out, not in the press's first
  // moment; a press that finds nobody says so for a few seconds)
  inOrder(main, [
    'function askForRider(hail) {\n    acceptHail(hail);\n    noRiderUntil = mode !== \'driver\' || fareTarget(fare) || race.locked() ? 0 : performance.now() + 3000;',
    'function requestRider(byKey = false) {',
    "if (mode === 'driver' && !walking.player && !riding && fareTarget(fare)) { if (simTick - bookedAt > 90) letRiderOut(); return; }",
    'if (!canRequestRider()) return;\n    askForRider(nearbyHail ?? promenade?.localHail(car, canLoad));\n  }',
  ], 'main.js, the ask');
  inOrder(session, [
    'function askForRider(car, hail, manual) {\n    const booked = acceptHail(car, hail, manual);\n    noRiderUntil = !manual || target() ? -Infinity : now + FARE_WORDS.noRiderMs / 1000 / DT;',
    'function request(car, manual = true) {',
    "if (manual && target()) { if (now - bookedAt > FARES.letOutAfter) letRiderOut('asked'); return false; }",
    'if (!canRequestRider()) return false;\n    const state = crowd();\n    return askForRider(car, nearbyHail ?? (state ? localHail(state, car, canLoad) : undefined), manual);',
  ], 'fare-session.mjs, the ask');
  assert.deepEqual([FARES.letOutAfter, FARE_WORDS.noRiderMs], [90, 3000]);
  // (the player is done with the fare: no pay, no card, no new rider called, the fare run's shift ends)
  has(main, 'function letRiderOut() {\n    if (!fareTarget(fare)) return false;\n    fare = null;\n    pullOverArmed = false;\n    curbDwell = 0;\n    globalThis.__sticky?.stopShift?.();');
  has(session, 'if (!target()) return false;');
  has(session, 'fare = null;\n    pullOverArmed = false;\n    curbDwell = 0;\n    host.stopShift?.();\n    return true;');
  has(main, 'if (lettingRiderOut()) return;\n    if (letRiderOut()) menu(false);\n    else {');
  has(session, "if (lettingRiderOut()) return false;\n    if (letRiderOut('menu')) return true;\n    askForRider(car, null, true);");

  // -- a tick, in main.js step's order: the pull-over, the tick counted and the rule read, the last
  // ride settled, the next asked for, what the cab stands for, the rider and the door
  inOrder(main, [
    "if (mode === 'driver' && canRequestRider()) {",
    'if (Math.abs(car.speed) > 2.2) pullOverArmed = true;',
    'const stop = nearbyHail?.stop;',
    'const close = stop && Math.hypot(car.x-stop.x, car.z-stop.z) < 5.4;',
    "curbDwell = hailDwell(curbDwell, { armed: pullOverArmed, close, speed: car.speed, waitingFor, menuOpen: !$('options').hidden }, DT);",
    // (main.js also holds a hail while the list after a race is up: the headset has no such list, README gaps)
    'if (curbDwell > HAIL_DWELL && !raceEnd.up()) acceptHail(nearbyHail);',
    "if (mode === 'driver' && fare?.phase === 'pickup') {",
    'onWay: pos.dist < 20 && pos.s < fare.pickup.s, speed: walking.player ? 0 : Math.abs(car.speed), dt: DT });',
    'pickupNear = r.near;\n      if (r.left) letRiderOut();',
    'simTick++;',
    'const rule = drivingRule(rules, ruleState, intersections.controls, pos.s, car.speed, simTick);',
    "if (fare?.phase==='complete' && !fare.settled\n        && (!promenade || ['alighting','walking-off','gone'].includes(promenade.passenger()?.state))) {",
    'fare.settled=true;',
    'nextDispatchTick=simTick+120;',
    'lastReceipt={amount:priceFare(fare),quote:fare.quoteCents,metres:Math.round(fare.metres),depleted:!!fare.depleted,\n        damage:fare.damageCents??0,late:Math.floor((fare.overdue??0)*LATE_CENTS_PER_S+1e-7)};',
    "if (lastReceipt.amount > 0) streetAudio?.effect('reward');",
    'meter.settle(fare)',
    "if (mode === 'tour' && !autopilot && !fareTarget(fare) && !lettingRiderOut() && simTick>=nextDispatchTick && $('options').hidden) {",
    'nextDispatchTick=simTick+60;',
    'acceptHail(promenade?.localHail(car,canLoad,true));',
    'const passenger = autopilot?.stop ?? fareTarget(fare);',
    'const stopping = rule && (!passenger || rule.s < passenger.s) ? rule : null;',
    'const rider = promenade?.passenger();',
    'const doorEvent = door.step(rider);',
    'if (doorEvent) streetAudio?.passenger(doorEvent);',
    'const standStill = lettingRiderOut() || promenade?.holdCab() || door.fraction > 0;',
    "const handlingDoor = rider?.state === 'boarding' || rider?.state === 'exiting' || doorBusy() ||\n      (rider?.state === 'boarded' && !fareTarget(fare));",
    // (empty: the cab left rolling after a bail, bail/, with the trainer rider's bike since Dec 31; the headset keeps the rider in)
    'const input = empty ? emptyInput(empty.t, empty.pull, empty.bike) : walking.player || handlingDoor ? {throttle:0,steer:0,brake:1,actions:0}',
    "promenade?.step(car,riding && fare ? {...fare, phase:'paused'} : fare,door.fraction,cab.boardPoint,parkLifeCode ? guests.concat(parkLifeCode.eventVisitors()) : guests,",
    "if (!riding && mode === 'tour') fare = creditTrafficStop(fare, waitingFor, car.speed);",
    'if (!riding) fare = updateFare(',
    'scoreRide(fare, before, advanced, bumps?.tipped(contacts)),',
    'waitingFor !== null || Boolean(walking.player) || Boolean(globalThis.__fogPlayground?.mapOpen?.()),',
    "!promenade || promenade.passenger()?.state === 'boarded',",
  ], 'main.js step, a fare');
  inOrder(session, [
    'function pullOver(car, tour, waitingFor, simTick = now) {',
    'if (!tour && canRequestRider()) {',
    'if (Math.abs(car.speed) > FARES.armSpeed) pullOverArmed = true;',
    'const stop = nearbyHail?.stop;',
    'const close = stop && Math.hypot(car.x - stop.x, car.z - stop.z) < FARES.pullOverM;',
    'curbDwell = hailDwell(curbDwell, { armed: pullOverArmed, close, speed: car.speed, waitingFor, menuOpen: false }, DT);',
    'if (curbDwell > HAIL_DWELL) acceptHail(car, nearbyHail, true);',
    "if (!tour && fare?.phase === 'pickup') {",
    'onWay: pos.dist < FARES.onRouteM && pos.s < fare.pickup.s, speed: Math.abs(car.speed), dt: DT });',
    "pickupNear = r.near;\n      if (r.left) letRiderOut('passed');",
    'function dispatchTick(car, simTick, tour) {',
    "if (fare?.phase === 'complete' && !fare.settled && (!crowd() || ['alighting', 'walking-off', 'gone'].includes(rider()?.state))) {",
    'fare.settled = true;',
    'nextDispatchTick = simTick + FARES.afterSettle;',
    'lastReceipt = { amount: priceFare(fare), quote: fare.quoteCents, metres: Math.round(fare.metres), depleted: !!fare.depleted,\n        damage: fare.damageCents ?? 0, late: Math.floor((fare.overdue ?? 0) * LATE_CENTS_PER_S + 1e-7) };',
    "if (lastReceipt.amount > 0) events.push({ type: 'effect', id: 'reward' });",
    'meter.settle(fare);',
    'if (tour && !target() && !lettingRiderOut() && simTick >= nextDispatchTick) {',
    'nextDispatchTick = simTick + FARES.retry;',
    'return acceptHail(car, state ? localHail(state, car, canLoad, true) : undefined, false);',
    'const event = door.step(r);',
    "if (event) events.push({ type: 'door', event });",
    'const standStill = () => lettingRiderOut() || holdCab() || door.fraction > 0;',
    "const handlingDoor = (r) => r?.state === 'boarding' || r?.state === 'exiting' || (r?.state === 'boarded' && !target());",
    'function after(car, before, advanced, waitingFor, tour, tipped = false) {',
    'if (tour) fare = creditTrafficStop(fare, waitingFor, car.speed);',
    "const aboard = rider()?.state === 'boarded';",
    'fare = updateFare(scoreRide(fare, before, advanced, tipped), car, DT, waitingFor !== null, !crowd() || aboard, aboard);',
    "if (!crowd() && ((was === 'pickup' && fare?.phase === 'drop') || (was === 'drop' && fare?.phase === 'complete'))) events.push({ type: 'door', event: 'shut' });",
  ], 'fare-session.mjs, a tick');
  // (with no crowd the door is heard shut as the ride is taken on and as it ends, before the next tick's door)
  inOrder(main, [
    'previousPhase = fare?.phase;',
    "promenade?.passenger()?.state === 'boarded',",
    "!promenade &&\n      ((previousPhase === 'pickup' && fare?.phase === 'drop') ||\n        (previousPhase === 'drop' && fare?.phase === 'complete'))\n    )\n      streetAudio?.passenger();",
  ], 'main.js step, the door with no crowd');
  has(main, "promenade.passenger()?.state === 'boarded',\n      promenade?.passenger()?.state === 'boarded',");
  assert.deepEqual([FARES.armSpeed, FARES.pullOverM, FARES.pullOverSpeed, FARES.afterSettle, FARES.retry], [2.2, 5.4, 0.45, 120, 60]);
  // (hail-dwell.mjs: the pull-over's time beside someone hailing, read by the game and the core alike)
  has(main, "import { hailDwell, HAIL_DWELL } from './hail-dwell.mjs';");
  has(session, "import { hailDwell, HAIL_DWELL } from '../../waterfront/hail-dwell.mjs';");
  has(main, "import { stepPickup } from './pickup-left.mjs';");
  has(session, "import { stepPickup } from '../../waterfront/pickup-left.mjs';");
  inOrder(core, [
    'function shiftBefore(guided) {',
    'shift.pullOver(car, guided, guide.waitingFor, tick);',
    'const rule = drivingRule(guide.rules, guide.state, guide.controls, navigation.nearest(car.x, car.z).s, car.speed, tick + 1);',
    'let found = shift.dispatchTick(car, tick + 1, ask);',
    'const goal = shift.target() ?? (navigation === route ? finishStop : null);',
    'const stopping = rule && (!goal || rule.s < goal.s) ? rule : null;',
    'guide.waitingFor = stopping && Math.abs(stopping.s - pos.s) < 4 && Math.abs(car.speed) < 1 ? stopping.kind : null;',
    'const rider = shift.doors();',
    'fareNow = { pos, stopping, stop: stopping ?? goal, standStill: shift.standStill(), handlingDoor: shift.handlingDoor(rider), guided };',
    'function advance(raw, driver, auto = false) {',
    'if (shift) shiftBefore(guided);',
    'if (driver) raw = driver();',
    'const atDoor = Boolean(shift && fareNow.handlingDoor);\n    if (atDoor) input = { throttle: 0, steer: 0, brake: 1, actions: 0 };',
    'stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);',
    'if (shift) shift.after(car, before, result.advanced, guide.waitingFor, guided, Boolean(bumps?.tipped(contacts)));',
    'if (shift && tick % FARES.hailEvery === 0) shift.lookForHail(car, guided);',
  ], 'drive-core.mjs, a shift\'s tick');
  // (the guided cab holds still for its rider: no pace, and the brake while they are at the door)
  has(core, 'const standStill = Boolean(shift && fareNow.standStill), atDoor = Boolean(shift && fareNow.handlingDoor);');
  has(core, 'if (atDoor) return { tour: true, throttle: 0, steer: 0, brake: 1 };');
  // (the crowd's step is handed the cab's board point and never reads it; nor the door's fraction)
  const crowd = read('waterfront/promenade/crowd.mjs');
  const passengerCode = crowd.slice(crowd.indexOf('function updatePassenger(state,car,fare,v,doorFraction,boardPoint){'), crowd.indexOf('export function stepCrowd('));
  assert.ok(passengerCode.length > 3000, 'crowd.mjs updatePassenger');
  assert.equal(passengerCode.split('boardPoint').length, 2, 'the board point is named once, where it is handed over');
  assert.equal(passengerCode.split('doorFraction').length, 2, 'and the door\'s fraction');
  has(crowd, 'updatePassenger(state,car,fare,v,doorFraction,boardPoint);');
  // (who the rider is: one of the residents, or one of the dispatch's 997)
  has(crowd, "p=state.passenger={tripId:fare.tripId,track:-1,id:resident?.id??(1000000+(hash(Math.round(fare.pickup.s*10))%997)),state:'waiting',spot,");
  const { FARE_RIDER_IDS } = await import('../core/drive-core.mjs');
  const { FARE_RIDERS } = await import('../tools/game-figures.mjs');
  assert.deepEqual({ ...FARE_RIDER_IDS }, { from: 1000000, count: 997 });
  assert.deepEqual({ ...FARE_RIDERS }, { ...FARE_RIDER_IDS });
  // (what the session reads of the rider: promenade/index.js passenger() and holdCab())
  const index = read('waterfront/promenade/index.js');
  has(index, "holdCab(){const p=state.passenger;return !!p&&(p.state==='approaching'||p.state==='boarding'||p.state==='exiting');},");
  has(session, "const holdCab = () => { const p = crowd()?.passenger; return !!p && (p.state === 'approaching' || p.state === 'boarding' || p.state === 'exiting'); };");
  // (the rider gets in and out through the cab's rear door, 76970e14: the crowd's doorMove)
  has(index, "const t=p.state==='boarding'?p.boardT:p.state==='exiting'?p.exitT:null;\n      return {id:p.id,tripId:p.tripId,state:p.state,entryMode:state.doorMove?'door-in':'board',exitMode:state.doorMove?'door-out':'alight',x:p.x,z:p.z,visible:p.visible,t,y:t===null?undefined:state.surface(p.x,p.z,p.base)};");
  has(session, "return { id: p.id, tripId: p.tripId, state: p.state, entryMode: state.doorMove ? 'door-in' : 'board', exitMode: state.doorMove ? 'door-out' : 'alight', x: p.x, z: p.z, visible: p.visible, t, y: t === null ? undefined : state.surface(p.x, p.z, p.base) };");
  has(index, 'localHail(car,canStop,guided=false){return localHail(state,car,canStop,guided);},');

  // -- every tenth of a second: who is hailing near a driver with no ride
  inOrder(main, [
    "} else if (mode !== 'intro' && mode !== 'flight' && seconds - lastHud > 0.1) {",
    "const canHail = mode === 'driver' && !race.locked() && !dailyOn() && canRequestRider();",
    'if (!canHail) promenade?.clearHail();',
    'nearbyHail = canHail ? promenade?.streetHail(car, canLoad) : null;',
    'const nearby = riderNear(nearbyHail);',
    "nearby ? 'Pick up rider' : 'Find a fare';",
  ], 'main.js, the hail');
  has(main, "import { riderNear } from './sticky/next-tip.mjs';");
  has(session, "import { riderNear } from '../../waterfront/sticky/next-tip.mjs';");
  inOrder(session, [
    'function lookForHail(car, tour) {',
    'const canHail = !tour && canRequestRider();',
    'if (!canHail && state) clearHail(state);',
    'nearbyHail = canHail && state ? streetHail(state, car, canLoad) ?? null : null;',
  ], 'fare-session.mjs lookForHail');
  assert.equal(FARES.hailEvery, 6, 'a tenth of a second of ticks');
  assert.equal(FARES.hailNearM, 28);

  // -- the dashboard's words (instruments.js paint) and the trip meter (main.js): the street the cab
  // is on and what comes next, the stop straight ahead of the arrow (goal-arrow.mjs), no turn told
  const instruments = read('waterfront/instruments.js');
  inOrder(instruments, [
    "const formatDistance = (m) => distanceText(m).replace(' ', '\\u00a0');",
    'const { here, ahead } = map.streets(car, !target);',
    "let dir = ahead ? 'Next: ' + ahead.name : place,",
    'const { metres: distance, bearing: turn } = goalDirection(target, car);',
    "const pickup = fare.phase === 'pickup';",
    "const boarding = pickup && ['approaching','boarding'].includes(riderState);",
    'const close = distance < (fare.manual ? 8 : 5);',
    // (fare.calm: the calm ride from Crissy Field, marina-fare.mjs at 'crissy', whose card says how to stop; the headset offers
    // no calm ride yet, so its fares take the words as before)
    "note = pickup ? (boarding ? 'Passenger boarding · stay stopped'\n        : close ? 'Stop beside the rider' : fare.calm ? 'Pick up at ' + fare.pickup.label : fare.parkRide ? marinaPickup : '')\n        : 'Drop off passenger · '+Math.ceil(fare.left)+' s';",
    "if (fare.calm) note = boarding ? 'Passenger boarding' : '';",
    "dir = boarding ? 'Passenger boarding' : close && !fare.calm ? 'Hold the brake' : (pickup ? 'Pickup' : 'Drop-off') + ' · ' + formatDistance(distance);",
    "arrow = close ? '●' : mapArrow(turn);",
    "if (!pickup && fare.tripId && !fare.calm) note = close ? 'Pull over to let your passenger out' : fare.parkRide ? parkDrop + ' · ' + Math.ceil(fare.left) + ' s' : '';",
    '} else if (receipt) note = receiptLine(receipt, performance.now() / 1000);',
    "else if (fare?.depleted) note = 'Fare ran out · passenger getting out';",
    "else if (riderState==='exiting' || riderState==='alighting') note = 'Passenger getting out';",
    "else if (fare?.phase === 'complete') note = 'Fare complete';",
    "else if (fare?.phase === 'expired') note = 'Fare expired';",
    "else if (mode === 'tour') note = 'Riding along · steer to take over';",
    "if(signalWait && !(receipt && note)) note = greenNote(fare?.phase==='drop' ? note : '', signalWait);",
    "el('street').textContent = here ?? place;",
  ], 'instruments.js paint');
  inOrder(session, [
    'const { here = null, ahead = null } = host.streets?.(car, !stop) ?? {};',
    'let dir = ahead ? FARE_WORDS.next + ahead.name : place, arrow = \'↑\', note = \'\';',
    'const { metres: distance, bearing: turn } = goalDirection(stop, car);',
    "const pickup = fare.phase === 'pickup';",
    "const boarding = pickup && ['approaching', 'boarding'].includes(riderState);",
    'const close = distance < (fare.manual ? 8 : 5);',
    "note = pickup ? (boarding ? FARE_WORDS.boarding : close ? FARE_WORDS.beside : fare.calm ? FARE_WORDS.calmPickup(fare.pickup.label) : fare.parkRide ? FARE_WORDS.marinaPickup : '') : FARE_WORDS.dropIn(Math.ceil(fare.left));",
    "if (fare.calm) note = boarding ? FARE_WORDS.boardingDir : '';",
    "dir = boarding ? FARE_WORDS.boardingDir : close && !fare.calm ? FARE_WORDS.holdBrake : (pickup ? FARE_WORDS.pickupDir : FARE_WORDS.dropDir) + ' · ' + formatDistance(distance);",
    "arrow = close ? '●' : mapArrow(turn);",
    "if (!pickup && fare.tripId && !fare.calm) note = close ? FARE_WORDS.pullOver : fare.parkRide ? FARE_WORDS.parkDrop + ' · ' + Math.ceil(fare.left) + ' s' : '';",
    '} else if (lastReceipt) note = receiptLine(lastReceipt, now * DT);',
    'else if (fare?.depleted) note = FARE_WORDS.ranOut;',
    "else if (riderState === 'exiting' || riderState === 'alighting') note = FARE_WORDS.gettingOut;",
    "else if (fare?.phase === 'complete') note = FARE_WORDS.complete;",
    "else if (fare?.phase === 'expired') note = FARE_WORDS.expired;",
    'else if (tour) note = FARE_WORDS.ridingAlong;',
    "if (signalWait && !(lastReceipt && note)) note = greenNote(fare?.phase === 'drop' ? note : '', signalWait);",
    'arrow, direction: dir || null, street: here ?? place, note: note || null,',
  ], 'fare-session.mjs text');
  assert.deepEqual([FARE_WORDS.boarding, FARE_WORDS.beside, FARE_WORDS.dropIn(7), FARE_WORDS.boardingDir, FARE_WORDS.holdBrake, FARE_WORDS.pickupDir, FARE_WORDS.dropDir, FARE_WORDS.next,
    FARE_WORDS.pullOver, FARE_WORDS.ranOut, FARE_WORDS.gettingOut, FARE_WORDS.complete, FARE_WORDS.expired, FARE_WORDS.ridingAlong],
  ['Passenger boarding · stay stopped', 'Stop beside the rider', 'Drop off passenger · 7 s', 'Passenger boarding', 'Hold the brake', 'Pickup', 'Drop-off', 'Next: ',
    'Pull over to let your passenger out', 'Fare ran out · passenger getting out', 'Passenger getting out', 'Fare complete', 'Fare expired', 'Riding along · steer to take over']);
  // (instruments.js: distances in feet, then miles, as units.mjs writes them, never broken between the number and its unit; the green's wait)
  const { distanceText } = await import('../../waterfront/units.mjs');
  for (const m of [0, 2.4, 47, 152, 999, 1609, 5000]) assert.equal(fareWords.formatDistance(m), distanceText(m).replace(' ', '\u00a0'));
  has(instruments, "export const greenNote = (note, seconds) => [note, 'Green in ' + seconds + ' s'].filter(Boolean).join(' · ');");
  assert.equal(fareWords.greenNote('', 5), 'Green in 5 s');
  assert.equal(fareWords.greenNote('Drop off passenger · 7 s', 5), 'Drop off passenger · 7 s · Green in 5 s');
  inOrder(main, [
    "const onboard = fare?.phase === 'drop';",
    "const quoted = onboard || fare?.phase === 'pickup';",
    'const left = Math.ceil(onboard ? fare.left : fare.allowance);',
    "$('trip-label').textContent = onboard ? 'Fare remaining' : 'Fare offered';",
    "if (deduction > 0) $('trip-loss').textContent = (fare.overdue > 0 ? 'Late' : fare.lastFault) + ' · −' + dollars(deduction) + ' total';",
    "$('trip-price').textContent = dollars(priceFare(fare));",
    "$('trip-time').textContent = left ? Math.floor(left/60) + ':' + String(left%60).padStart(2,'0') : 'Late';",
    "$('trip-meter').classList.toggle('urgent', left <= 12);",
  ], 'main.js, the trip meter');
  has(main, 'const deduction = fare.quoteCents - priceFare(fare);');
  inOrder(session, [
    "const onboard = fare?.phase === 'drop', quoted = onboard || fare?.phase === 'pickup';",
    'const left = Math.ceil(onboard ? fare.left : fare.allowance), deduction = fare.quoteCents - priceFare(fare);',
    'label: onboard ? FARE_WORDS.remaining : FARE_WORDS.offered,',
    'price: dollars(priceFare(fare)),',
    "time: left ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : FARE_WORDS.late,",
    'loss: deduction > 0 ? FARE_WORDS.loss(fare.overdue > 0 ? FARE_WORDS.late : fare.lastFault, deduction) : null,',
    'urgent: left <= FARE_WORDS.urgentS,',
  ], 'fare-session.mjs, the trip meter');
  assert.deepEqual([FARE_WORDS.remaining, FARE_WORDS.offered, FARE_WORDS.late, FARE_WORDS.loss('Collision', 299), FARE_WORDS.urgentS], ['Fare remaining', 'Fare offered', 'Late', 'Collision · −$2.99 total', 12]);
  // (the shift's total, and the buttons)
  inOrder(main, [
    "import { walletLabel } from './wallet-label.mjs';",
    "const shift=meter.read();",
    "document.querySelector('.shift-label').textContent = walletLabel(shift.cents);",
    "$('ride-count').textContent=shift.rides+(shift.rides===1?' ride':' rides');",
    ": lettingRiderOut()\n        ? 'Passenger exiting'\n        : fareTarget(fare)\n          ? 'Cancel fare'",
  ], 'main.js, the shift meter');
  // (the hail button: with a fare the same press lets the rider out, or calls the pickup off; else it finds a rider)
  inOrder(main, [
    "const does = canLetOut ? dailyOn() ? 'End shift' : fare.phase === 'drop' ? 'Let rider out' : 'Cancel pickup' : nearby ? 'Pick up rider' : 'Find a fare';",
  ], 'main.js, the hail button');
  const { walletLabel } = await import('../../waterfront/wallet-label.mjs');
  has(main, "if (!walking.player && !riding && !busy && (promenade?.holdCab() || door.fraction > 0)) actPrompt = { label: 'Wait for your rider', action: null };");
  assert.deepEqual([walletLabel(-1), walletLabel(0), FARE_WORDS.rides(1), FARE_WORDS.rides(4), FARE_WORDS.find, FARE_WORDS.pickUpRider, FARE_WORDS.exiting, FARE_WORDS.cancel, FARE_WORDS.letOut, FARE_WORDS.cancelPickup, FARE_WORDS.wait],
    ['In the hole', 'Cash', '1 ride', '4 rides', 'Find a fare', 'Pick up rider', 'Passenger exiting', 'Cancel fare', 'Let rider out', 'Cancel pickup', 'Wait for your rider']);
  has(session, "import { walletLabel } from '../../waterfront/wallet-label.mjs';");
  has(session, 'shift: { total: signedDollars(shift.cents), label: walletLabel(shift.cents), rides: FARE_WORDS.rides(shift.rides), debt: shift.cents < 0 },');
  has(session, 'prompt: holdCab() || door.fraction > 0 ? FARE_WORDS.wait : null,');

  // -- the stop's mark (markers.js show): a pool of light on the road brightest at its band, a low curtain of
  // light rising from the band, one soft beam from afar, the bobbing beacon; how each fades as the cab comes up
  const markers = read('waterfront/markers.js');
  inOrder(markers, [
    'const ring = new T.Mesh(new T.RingGeometry(3.5, 4.2, 80), paint);',
    "+ ' void main(){ float r = length(vP) / 3.85; float band = exp(-pow((r - 1.0) * 9.0, 2.0)); float pool = smoothstep(1.35, 0.0, r) * 0.45;'",
    "+ ' gl_FragColor = vec4(color, clamp((pool + band) * opacity * 2.4, 0.0, 1.0));",
    'transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,',
    'const disc = new T.Mesh(new T.CircleGeometry(5.2, 64), fill);',
    'const CURTAIN_H = 2.6;',
    "+ ' void main(){ float fade = pow(1.0 - vU.y, 1.8); float shimmer = 0.82 + 0.18 * sin(vU.x * 75.398 + time * 2.5);'",
    "+ ' gl_FragColor = vec4(color, fade * shimmer * opacity);",
    'transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: false,',
    'const curtain = new T.Mesh(new T.CylinderGeometry(3.85, 3.85, CURTAIN_H, 64, 1, true).translate(0, CURTAIN_H / 2, 0), curtainMat);',
    'const COLUMN_H = 60;',
    "+ ' void main(){ float mid = abs(dot(normalize(vN.xz), normalize(vV.xz))); float a = pow(mid, 2.0) * pow(1.0 - vH, 1.3);'",
    'transparent: true, depthWrite: false, side: T.FrontSide, fog: false,',
    'const column = new T.Mesh(new T.CylinderGeometry(1.5, 1.5, COLUMN_H, 24, 1, true).translate(0, COLUMN_H / 2, 0), beamMat);',
    'const halo = new T.Mesh(new T.RingGeometry(0.57, 0.65, 48), paint);',
    'const beacon = new T.Mesh(new T.OctahedronGeometry(0.25), paint.clone());',
  ], 'markers.js, the stop');
  assert.deepEqual(JSON.parse(JSON.stringify({ ...FARE_MARK, pool: { ...FARE_MARK.pool, peak: undefined } })), {
    pickup: '#5df2a8', drop: '#ff9f1c', band: [3.5, 4.2], bandLift: 0.224, discLift: 0.22,
    pool: { radius: 5.2, edge: 3.85, sharp: 9, reach: 1.35, depth: 0.45, gain: 2.4 },
    curtain: { radius: 3.85, height: 2.6, lift: 0.2, fade: 1.8, shimmer: [0.82, 0.18], waves: 75.398, rate: 2.5 },
    beam: { height: 60, radius: 1.5, middle: 2, fade: 1.3, strength: 0.95 },
    beacon: { radius: 0.25, lift: 3.8, bob: 0.16, bobRate: 2.2, turn: 0.8 },
    rider: { out: 3.1, lift: 0.4, haloLift: 0.02 },
  });
  // (the pool as its shader has it: the band at r = 1 of its 3.85 m, the pool's reach, clamped by the opacity's gain)
  const { poolLight } = await import('../core/fare-session.mjs');
  const glslStep = (e0, e1, v) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  for (const r of [0, 0.3, 0.9, 1, 1.1, 1.34, 1.35]) assert.ok(Math.abs(poolLight(r) - (glslStep(1.35, 0, r) * 0.45 + Math.exp(-(((r - 1) * 9) ** 2)))) < 1e-12, `pool at ${r}`);
  inOrder(markers, [
    'return function show(fare, target, seconds, car, lead = true) {',
    "paint.color.set(fare.phase === 'pickup' ? '#5df2a8' : '#ff9f1c');",
    'curtainMat.uniforms.time.value = seconds;',
    'const distance = Math.hypot(car.x - x, car.z - z);',
    'const approach = T.MathUtils.smoothstep(distance, 7, 22);',
    'paint.opacity = 0.62 + 0.18 * approach + 0.12 * Math.sin(seconds * 4);',
    'fill.uniforms.opacity.value = 0.16 + 0.12 * approach;',
    'curtainMat.uniforms.opacity.value = 0.22 + 0.4 * approach;',
    'curtain.position.set(x, y + 0.2, z);',
    'beacon.material.opacity = 0.8 * approach;',
    'ring.position.set(x, y + 0.224, z);',
    'disc.position.set(x, y + 0.22, z);',
    'const far = T.MathUtils.smoothstep(distance, 12, 40), w = Math.max(1, Math.min(5, distance / 150));',
    'column.scale.set(w, 1, w);',
    'beamMat.uniforms.opacity.value = 0.95 * far;',
    'beacon.position.set(x, y + 3.8 + Math.sin(seconds * 2.2) * 0.16, z);',
    'beacon.rotation.y = seconds * 0.8;',
    'const rx = x + Math.cos(heading) * 3.1,',
    'rz = z + Math.sin(heading) * 3.1,',
    'ry = ground(rx, rz) + 0.4;',
    "rider.visible = halo.visible = fallbackRider && fare.phase === 'pickup';",
    'rider.position.set(rx, ry, rz);',
    'rider.rotation.y = -heading - Math.PI / 2;',
    'halo.position.set(rx, ry + 0.02, rz);',
  ], 'markers.js show');
  inOrder(session, [
    'function marks(car, seconds, ground) {',
    'const distance = Math.hypot(car.x - x, car.z - z);',
    'const approach = MathUtils.smoothstep(distance, 7, 22);',
    'const far = MathUtils.smoothstep(distance, 12, 40), w = Math.max(1, Math.min(5, distance / 150));',
    'const { heading } = stop, rx = x + Math.cos(heading) * FARE_MARK.rider.out, rz = z + Math.sin(heading) * FARE_MARK.rider.out;',
    'const ry = ground(rx, rz) + FARE_MARK.rider.lift;',
    '0.62 + 0.18 * approach + 0.12 * Math.sin(seconds * 4), 0.16 + 0.12 * approach,',
    '0.22 + 0.4 * approach, curtainTurn(seconds),',
    '0.8 * approach,',
    'y + FARE_MARK.beacon.lift + Math.sin(seconds * FARE_MARK.beacon.bobRate) * FARE_MARK.beacon.bob, seconds * FARE_MARK.beacon.turn,',
    'far, w,',
    "!crowd() && fare.phase === 'pickup' ? 1 : 0, rx, ry, rz, -heading - Math.PI / 2];",
  ], 'fare-session.mjs marks');
  // (the curtain's shimmer of time t is the shimmer of time 0 turned: sin(u·waves + t·rate) = sin((u + t·rate/waves)·waves))
  const { curtainTurn } = await import('../core/fare-session.mjs');
  assert.ok(Math.abs(curtainTurn(3) + (3 * 2.5 / 75.398) * 2 * Math.PI) < 1e-12);
  has(main, 'markers = createMarkers(scene, ground, !promenade),');
  has(main, 'markers(fare, fareTarget(fare), seconds, car, !ownGoal);');
  // (no chevrons along the street since the one arrow at the goal, 39061b55: fare-arrows.mjs is gone and markers.js places none)
  assert.ok(!existsSync(new URL('../../waterfront/fare-arrows.mjs', import.meta.url)) && !markers.includes('fareArrows') && !markers.includes('arrows('), 'markers.js places no chevrons');
  // (the headset's loop: a shift's drive does not end while a ride is in hand, one set down is
  // unpaid, or its rider is at the cab; fares.spec-node.mjs holds the same rule to a whole shift)
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift');
  has(loop, 'if event.phase == "arrived" { awaitingPay = true } else if event.phase == "paid" || event.phase == "cancelled" || event.phase == "booked" { awaitingPay = false }');
  // (the drive goes on after a shift's end, as the game's does: only the course's finish ends it)
  has(loop, 'if frame.finished && abs(frame.speed) < 0.5 && !shiftBusy(frame) {');
  assert.ok(!loop.includes('runOver('), 'a shift that ends does not end the drive');
  has(loop, 'if frame.fareInHand || awaitingPay { return true }');
  has(loop, 'case .approaching, .boarding, .boarded, .exiting, .alighting: return true');
  const tests = read('visionos/tests/fares.spec-node.mjs');
  has(tests, "if (e.phase === 'arrived') seen.awaitingPay = true; else if (['paid', 'cancelled', 'booked'].includes(e.phase)) seen.awaitingPay = false;");
  has(tests, "|| ['approaching', 'boarding', 'boarded', 'exiting', 'alighting'].includes(riderName[f.rider]);");
  assert.deepEqual(missed, [], 'lines of the game or of the core that have moved');
});

test('the horn still sounds as street-audio.js plays the stock one, is read as main.js reads it, and turns the crowd as promenade/index.js does', async () => {
  const { HORN } = await import('../core/drive-core.mjs');
  const audio = read('waterfront/street-audio.js'), promenade = read('waterfront/promenade/index.js');
  const core = read('visionos/core/drive-core.mjs'), loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift');
  const controls = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Controls.swift'), app = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const has = (text, line, what = line) => { if (!squash(text).includes(squash(line))) missed.push(what.slice(0, 140)); };
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the sound: the stock recording, looped, up to 0.34 in 15 ms; let go, to nothing at 35 ms and stopped at 45 ms
  assert.deepEqual({ ...HORN }, { clip: 'horn', gain: 0.34, attack: 0.015, release: 0.035, stop: 0.045, loop: true });
  inOrder(audio, [
    "for (const id of ['door-close', 'horn','step-1','step-2','step-3','step-4', ...KERB_CLIPS, ...CRASH_CLIPS]) {",
    "fetch(CITY_ASSET_ROOT + 'audio/' + id + '.mp3')",
    "if (!custom) return sounds.get('horn');",
    'function horn(held) {',
    'level.gain.setTargetAtTime(level.gain.value, t, 0.004);',
    `level.gain.linearRampToValueAtTime(0, t + ${HORN.release});`,
    `voice.stop(t + ${HORN.stop});`,
    "} else if (held && !sounding && ctx.state === 'running' && (custom || sounds.has('horn'))) {",
    'voice.loop = !custom || custom.loop;',
    'level.gain.setValueAtTime(0, t);',
    `level.gain.linearRampToValueAtTime(${HORN.gain}, t + ${HORN.attack});`,
    'level.connect(bus);',
  ], 'street-audio.js horn');
  // -- read each step: the H key, a click of the controller's right stick (A is the boost), the touch Horn; a press turns the crowd
  has(read('waterfront/pad-buttons.mjs'), 'export const padHorn = (pad, { quiet = false, onFoot = false } = {}) => !quiet && !onFoot && down(pad, PAD.r3);');
  inOrder(main, [
    "const padHonk = padHorn(pad, { quiet: padInMenu, onFoot: Boolean(walking.player) }), horn = foot('h') || padHonk || touch.has('horn');",
    'else streetAudio?.horn(horn);',
    'if(horn&&!hornHeld)promenade?.horn(car);',
    'hornHeld=horn;',
  ], 'main.js step, the horn');
  has(promenade, 'horn(car){noticeHorn(state,car);view.horn();},');
  has(core, 'noticeHorn(crowd, car);');
  // -- the app reads the same three and presses once a press
  has(controls, 'public static func isDown(pad: PadState?, touch: TouchState, key: Bool) -> Bool { key || (pad?.rightStickClick ?? false) || touch.horn }');
  // (not while the garage is open, which reads A as its own: garage-view.js "A would honk"; nor until a
  // button held as it closes is let go)
  has(app, 'let hornDown = HornKey.isDown(pad: pad, touch: model.touch, key: input.hornKey())');
  has(app, 'let honking = !garageOpen && !hornBlocked && model.phase == .driving && hornDown');
  inOrder(loop, ['case .horn:', 'guard phase == .driving else { break }', 'core.horn()'], 'DriveLoop.swift, the horn');
  assert.deepEqual(missed, [], 'lines of the game or of the app that have moved');
});

test('the footsteps are still heard as street-audio.js has footsteps.mjs pick, time and play them, from the bonnet', async () => {
  const { FOOTSTEP_LINE, CUTOFF, stepRate, STEP_PITCHES } = await import('../tools/capture-footsteps.mjs');
  const audio = read('waterfront/street-audio.js'), steps = read('waterfront/promenade/footsteps.mjs');
  const core = read('visionos/core/drive-core.mjs'), app = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const has = (text, line, what = line) => { if (!squash(text).includes(squash(line))) missed.push(what.slice(0, 140)); };
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the street audio runs footsteps.mjs each frame with the promenade's people, from the bonnet in the cab
  inOrder(audio, [
    "for (const id of ['door-close', 'horn','step-1','step-2','step-3','step-4', ...KERB_CLIPS, ...CRASH_CLIPS]) {",
    'function play(id, gain, rate, cutoff = 0, pan = 0) {',
    'source.playbackRate.value = rate;',
    'trim.gain.value = gain;',
    "filter.type = 'lowpass';",
    'filter.frequency.value = cutoff;',
    // (`walker`: the player on foot, whose own steps play instead; the headset's player is always in the cab)
    "inCar = cameraMode === 'bonnet';",
    'footsteps.update(walker ?? car, viewer, people, guests, seconds, dt, !walker && inCar, play);',
  ], 'street-audio.js footsteps');
  // (main.js: the promenade's people, and of those the app has, the fare's rider while they show)
  inOrder(main, [
    'streetAudio?.environment(',
    'promenade?.state.people ?? [],',
    'dt, streetViewer, promenade?.state.passenger?.visible ? guests.concat(promenade.state.passenger) : guests,',
    'racePaused ? null : walking.player,',
  ], 'main.js frame, the street audio');
  // -- footsteps.mjs: the walker's pitch and the bonnet's lowpass (the clips are rendered at these),
  // and whose step it played named right after it plays (the core reads that to place the step)
  inOrder(steps, [
    'const HEARING_RADIUS=12,MAX_WALKERS=4;',
    'if(!w||w.onFare||w.visible===false||w.v<.3||w.dodge?.hop>0)continue;',
    FOOTSTEP_LINE,
    'count++;last={id:w.id,variant,pan,gain,distance:d};',
  ], 'footsteps.mjs');
  assert.equal(CUTOFF, 1450);
  assert.deepEqual(Array.from({ length: STEP_PITCHES }, (_, p) => stepRate(p)), [0, 1, 2, 3, 4, 5].map((id) => .94 + .025 * (id % 6)));
  // -- the core runs it after the crowd's step, and the app plays what it says from the walker
  inOrder(core, [
    'const others = crowd.passenger?.visible ? guests().concat(crowd.passenger) : guests();',
    'footsteps.update(car, { x: car.x, z: car.z, fx: 0, fz: -1 }, crowd.people, others, tick * DT, DT, FOOTSTEPS.fromBonnet, play);',
  ], 'drive-core.mjs hearFootsteps');
  inOrder(core, ['stepCrowd(crowd, car,', 'if (crowd) hearFootsteps();'], 'drive-core.mjs tick, the footsteps after the crowd');
  has(app, 'case "footstep": footsteps?.play(event)');
  assert.deepEqual(missed, [], 'lines of the game or of the app that have moved');
});

test("the line still pays as race/index.js books it, into the taxi's one wallet", () => {
  const race = read('waterfront/race/index.js'), session = read('visionos/core/race-session.mjs'), meter = read('waterfront/taximeter.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (the game: its page session's money line, settled at the finish, the stake and then the award booked)
  inOrder(race, [
    "const moneyId = (raceId) => 'race:' + session + ':' + raceId + ':leg1';",
    "case 'finish': {",
    'const settled = settleFinish({ event: e, order: finalOrder, openingRun: state.openingRun, openingPays, openingPaid: state.openingRun && openingPrize.paid(true), rematch, moneyId: moneyId(e.raceId), level: levelNow() });',
    'if (settled.stake) Promise.resolve(meter.adjust(settled.stake.id, settled.stake.cents)).catch(() => {});',
    'const award = settled.reward ?? settled.purse;',
    'if (award) Promise.resolve(meter.adjust(award.id, award.cents)).catch(() => {});',
  ], 'race/index.js finish');
  // (the taximeter's one wallet, under the key the taxi shift keeps it by too)
  inOrder(meter, ["const storageKey = 'fog-city-waterfront.wallet.v2';", 'async function adjust(id, deltaCents) {', 'await book(id, deltaCents, false);'], 'taximeter.mjs');
  // (the app: the same, its session the device's count of races)
  inOrder(session, [
    'const meter = createTaximeter(storage);',
    "return 'race:' + session + ':' + raceId + ':leg1';",
    "else if (e.type === 'finish') {",
    'const settled = settleFinish({ event: e, order: keys, openingRun: state.openingRun, openingPays, openingPaid: Boolean(state.openingRun) && openingPrize.paid(true), rematch: null, moneyId: moneyId(e.raceId), level });',
    'if (settled.stake) meter.adjust(settled.stake.id, settled.stake.cents);',
    'const award = settled.reward ?? settled.purse;',
    'if (award) meter.adjust(award.id, award.cents);',
  ], 'race-session.mjs finish');
  assert.deepEqual(missed, [], 'lines of the game or of the app that have moved');
});

test('the streetcars still run, meet the cab and the traffic, hold for a race and are drawn as main.js and streetcar/index.js do', () => {
  const index = read('waterfront/streetcar/index.js'), service = read('waterfront/streetcar/service.mjs'), physics = read('waterfront/streetcar/physics.mjs');
  const race = read('waterfront/race/index.js'), core = read('visionos/core/drive-core.mjs'), cabin = read('waterfront/streetcar/cabin/index.js');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (the game: made on the world's own ground, met after the traffic, stepped after it with the
  // traffic as its vehicles, the island under the tyres, back at the terminals on a restart, held by a race)
  inOrder(main, [
    'const streetcars = createStreetcars(scene, {', 'world,', 'roads,', 'muni: startTransit,', 'assetRoot: CITY_ASSET_ROOT, renderer,',
    'return shore === null ? curbs.contact(x, z) || streetcars.contact(x, z) || highwayMedian(x, z) || surface.height(x, z)',
    // (the Wharf loop's F-line cars, wharf-streetcar/, between the streetcars and the cable cars: core/wharf-streetcars.mjs, its own test below)
    '...parked.nearby(point), ...traffic.nearby(point), ...streetcars.nearby(point), ...wharfCars.nearby(point), ...cablecars.nearby(point),',
    "rails: (held) => { streetcars.setHold?.(held); wharfCars.setHold(held); cablecars.setHold?.(held); },",
    'streetcars.reset();',
    'traffic.update(contacts, car, simTick, movingPeople, [], peopleNear, streetViewer);',
    "const railVehicles = traffic.vehicles.concat(strays.map(st => st.record), taxiPark ? [{ id: 'taxi-parked', state: taxiPark.car }] : []);",
    'streetcars.update(contacts, aboard ? null : car, railVehicles, driven);',
  ], 'main.js');
  assert.ok(!/createStreetcars\(scene, \{[^}]*ground/.test(main), 'main.js hands the streetcars no ground of its own: index.js takes the world\'s mesh');
  inOrder(race, ["case 'grid': {", 'body?.rails?.(railHoldFor(course));', "case 'end':", 'body?.rails?.(null);'], 'race/index.js');
  inOrder(index, [
    'const ISLAND_RAMP = 0.24;',
    'export function islandContact(alignment, x, z) {',
    'const ground = options.ground ?? ((x, z) => meshGroundHeight(world, x, z));',
    'const alignment = buildAlignment(roads, muni, ground);',
    'const viewRadius = (LAYOUT.north - LAYOUT.south) / 2 + 900;',
    'const cabinRange = high ? CABIN_M : CABIN_LOW_M;',
    'const open = car.mode === \'dwell\' ? car.door : 0;',
    'const angle = (side > 0 ? open : 0) * 1.45;',
    'local.makeRotationY(turn).setPosition(side * (HW - 0.02), 0, leaf ? z1 : z0);',
    'const sign = signs[car.leg];',
    'nearby(car) {', 'const near = nearbyBodies(alignment, state, car);', 'bodies = near.bodies;', 'return near.circles;',
    'setHold(fn) { railHold = typeof fn === \'function\' ? fn : null; },',
    'update(contacts = [], car = null, traffic = [], driven = null) {',
    'if (car) vehicles.push(vehicleBox(CAB_KEY, car));',
    'for (const v of traffic) if (v?.state) vehicles.push(vehicleBox(v.id, v.state, v.model?.dimensions));',
    'state = stepStreetcars(alignment, state, { contacts, bodies, vehicles, driven, held: railHold });',
    'bodies = {};',
    'Math.hypot(observer.x - midpoint.x, observer.z - midpoint.z) < viewRadius;',
    'contact: (x, z) => islandContact(alignment, x, z),',
    'reset() {', 'state = initialState(alignment);', 'bodies = {};',
  ], 'streetcar/index.js');
  assert.ok(cabin.includes('export const CABIN_M=70,CABIN_LOW_M=40;'), 'cabin/index.js CABIN_M');
  // (index.js's islandContact, which the core copies word for word but the names of what it imports)
  const theirs = index.slice(index.indexOf('export function islandContact(alignment, x, z) {'), index.indexOf('\n}\n', index.indexOf('export function islandContact(alignment, x, z) {')));
  const mine = core.slice(core.indexOf('export function islandContact(alignment, x, z) {'), core.indexOf('\n}\n', core.indexOf('export function islandContact(alignment, x, z) {')));
  assert.equal(squash(mine).replace(/RAIL_LAYOUT/g, 'LAYOUT').replace(/railFrameLocal/g, 'frameLocal').replace(/STREETCARS\.islandRamp/g, 'ISLAND_RAMP'), squash(theirs));
  // (what lets the core leave out the traffic far from the block: a car looks for what is in its way
  // only by sweeping its front slice along its own leg, never past the leg's end, and a vehicle's
  // place counts out to the look ahead)
  inOrder(service, [
    'for(const tau of SERVICE.lookahead){', 'if(tau>0&&speed<.05)break;', 'probes??=sweepProbes(path,car.s,reach);',
    'const box={x:o.x+o.vx*tau,z:o.z+o.vz*tau,heading:o.heading,hl:o.hl,hw:o.hw};', 'const g=clearAhead(path,car.s,box,reach,{probes});',
    'const others=[...vehicles,...streetcarBoxes(alignment,state.cars,car)];',
  ], 'service.mjs obstruction');
  inOrder(physics, [
    'export function clearAhead(path,s,box,reach,{slice=2.5,margin=.15,step=.5,probes}={}){',
    'const front=pathAt(path,s+HALF+t),back=pathAt(path,s+HALF+t-slice);',
    'return {x:(front.x+back.x)/2,z:(front.z+back.z)/2,heading:Math.atan2(dx/l,-dz/l),hl:slice/2,hw:HW};',
  ], 'physics.mjs clearAhead');
  assert.ok(read('waterfront/streetcar/alignment.mjs').includes('if(s>=path.length)return [n-2,1];'), 'pathAt stops at the path\'s end');
  // (the core: the same order and calls)
  inOrder(core, [
    'return shore === null ? kerbContact(x, z) || (rails ? islandContact(rails, x, z) : 0) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, kerbContact(x, z)) : shore.h;',
    'traffic?.reset();', 'rail = rails ? railsAtStart(rails) : null;', 'railHeld = null;',
    'railHeld = rails || cable || wharfCars ? railHoldFor(race.course) : null;',
    'if (traffic) obstacles.push(...traffic.nearby(car));', 'obstacles.push(...railsNear(car, true));',
    'traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());', 'stepRails(contacts);',
    'return { x: middle.x, z: middle.z, m: far + Math.hypot(1.25, RAIL_SPEC.car.width / 2) + 0.15 + 0.5, lookS: Math.max(...RAIL_SERVICE.lookahead) };',
    'rail = stepStreetcars(rails, rail, { contacts, bodies: railBodies, vehicles, driven: null, held: race ? railHeld : null });',
    'railBodies = {};',
    "return [p.x, p.y, p.z, p.heading, p.pitch, c.mode === 'dwell' ? c.door : 0, STREETCAR_LEGS.indexOf(c.leg)];",
  ], 'drive-core.mjs');
  // (the kit and the app: placed, swung and shown as index.js draws them)
  inOrder(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Streetcars.swift'), [
    'hypot(x - view.x, z - view.z) < view.rangeM',
    'translation(x, y, z) * rotationY(-heading) * rotationX(pitch)',
    'let angle = (side > 0 ? open : 0) * doors.swing',
    'let turn = side > 0 ? (leaf == 1 ? Double.pi + angle : -angle) : (leaf == 1 ? Double.pi - angle : angle)',
    'return translation(side * (halfWidth - doors.inset), 0, leaf == 1 ? z1 : z0) * rotationY(turn)',
    'translation(0, y, Double(end) * z) * rotationY(end < 0 ? Double.pi : 0)',
  ], 'Streetcars.swift (kit)');
  inOrder(read('visionos/FogCityVision/Sources/Streetcars.swift'), [
    'let shown = info.shown(x: viewer.x, z: viewer.z)',
    'cars[i].root.transform = Transform(matrix: pose.matrix)',
    'let near = pose.within(info.view.cabinM, x: viewer.x, z: viewer.z)',
    'open: pose.open, halfWidth: scene.halfWidth, doors: info.doors))',
    'for sign in signs where sign.isEnabled != (leg == pose.leg) { sign.isEnabled = leg == pose.leg }',
  ], 'Streetcars.swift (app)');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['fareMarks?.update(out.fareMark, style: runner.shift?.mark, eye: e)', 'streetcars?.update(out.streetcars, viewer: e)',
    'streetcars?.riders(out.streetcarRiders, poses: out.streetcars, viewer: e)'], 'DriveSession.swift');
  // -- the riders inside the cars: placed by the cabin's aboard.mjs with each car's carPose, in the
  // body the cabin picks (characterFor of the roster, copied by the core), posed by pose.mjs as
  // the cabin poses its bodies, drawn within the cabin's range to its cap, in the car's frame
  inOrder(main, ['streetcars.passengers(transitPeople, camera);'], 'main.js (the riders inside)');
  inOrder(index, [
    'const p = carPose(alignment, car);', 'poses[i] = p;',
    'passengers(people = [], camera = null) {',
    'near[i] = !!poses[i] && Math.hypot(viewer.x - poses[i].x, viewer.z - poses[i].z) < cabinRange;',
    'cabin.passengers(people, state.cars, poses, dt, matrices, near);',
  ], 'streetcar/index.js (the riders inside)');
  inOrder(cabin, [
    "import {RIDER_FILES} from '../../occupants/roster.mjs';",
    'export const kindOf=id=>characterFor(id,RIDER_FILES.length);', 'const CAP=12;',
    "const clip=gltf.animations.find(a=>a.name==='idle');",
    'if(clip){const mixer=new T.AnimationMixer(root);mixer.clipAction(clip).play();mixer.update(0);mixer.stopAllAction();mixer.uncacheRoot(root);}',
    'const standMeasures=step(()=>standRocketbox(root));', 'const standingGeo=step(()=>bakeSkinned(skinned));',
    // (seated a step a task, pose.mjs seatSteps; game-occupants.mjs seats them at once, seatRocketbox runs the same steps)
    'const seating=seatSteps(root);', 'const {measures}=seat.value;', 'const seatedGeo=step(()=>bakeSkinned(skinned));',
    'const bodies=aboard.update(people,cars,poses,dt);', 'const k=kindOf(b.id);',
    'const inRange=b.car===null?near.some(Boolean):near[b.car];', 'if(!inRange){culled++;continue;}',
    'if(slot>=CAP)continue;', 'q.setFromAxisAngle(up,b.yaw);pos.set(b.x,b.y,b.z);local.compose(pos,q,one);',
    'if(b.car===null)mesh.setMatrixAt(slot,local);', 'else mesh.setMatrixAt(slot,world.multiplyMatrices(matrices[b.car],local));',
  ], 'streetcar/cabin/index.js');
  const humans = read('src/render/crowd-humans.ts');
  const bodyOf = (text, head) => { const at = text.indexOf(head); assert.ok(at >= 0, head); return text.slice(text.indexOf('{', at), text.indexOf('\n}\n', at)); };
  assert.equal(squash(bodyOf(core, 'export function characterFor(id, characters) {')), squash(bodyOf(humans, 'export function characterFor(id: number, characters: number = CROWD_FILES.length): number {')),
    'the core\'s characterFor is crowd-humans.ts\'s');
  inOrder(core, [
    'const inside = transit ? createAboard() : null;',
    'insideBodies = inside.update(transitPeople, rail.cars, rail.cars.map((c) => railCarPose(rails, c)), DT);',
    'out.push(b.car ?? -1, STREETCAR_RIDER_POSES.indexOf(b.pose), characterFor(b.id, STREETCAR_RIDERS.bodies), b.x, b.y, b.z, b.yaw);',
  ], 'drive-core.mjs (the riders inside)');
  inOrder(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Streetcars.swift'), [
    'translation(x, y, z) * rotationY(yaw)',
    'if let car = rider.car { inRange = near.indices.contains(car) && near[car] } else { inRange = near.contains(true) }',
    'guard slot < cap else { continue }',
  ], 'Streetcars.swift (kit, the riders inside)');
  inOrder(read('visionos/FogCityVision/Sources/Streetcars.swift'), [
    '(place >= 0 ? cars[place].root : root).addChild(made)', 'entity.transform = Transform(matrix: rider.matrix)',
  ], 'Streetcars.swift (app, the riders inside)');
  // -- the F line's riders: made on main.js's ground and the route kerbs' stone top, stepped after
  // the streetcars with the cab and the game's camera, among the crowd's guests, heard, drawn on foot
  // by the view (their looks by their ids alone), started over on a restart
  inOrder(main, [
    'const curbTop = stoneTop(routeCurbs.segments);',
    'const transit = createStreetcarRiders(streetcars,{ground,stripTop:curbTop});',
    'const keepRiders = createStandIns();',
    'let transitPeople = keepRiders(transit.people()), guests = trailLife.fliers;',
    'transit.reset();',
    'streetcars.update(contacts, aboard ? null : car, railVehicles, driven);',
    'transit.step(car,streetViewer);', 'transitPeople=keepRiders(transit.people());',
    // (the Palace's lagoon, the shops' visitors, those who walk off a taxi, a mission's people: none on the headset's streets)
    'guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people(),missions()?.people?.() ?? []);',
    "promenade?.step(car,riding && fare ? {...fare, phase:'paused'} : fare,door.fraction,cab.boardPoint,parkLifeCode ? guests.concat(parkLifeCode.eventVisitors()) : guests,",
    'dt, streetViewer, promenade?.state.passenger?.visible ? guests.concat(promenade.state.passenger) : guests,',
  ], 'main.js (the riders)');
  const view = read('waterfront/promenade/view.js'), riders = read('waterfront/streetcar/riders/riders.mjs');
  inOrder(view, [
    "const canDress=w=>w.dog||w.leader>=0||w.mate>=0||state.tracks[w.track]?.kind==='plaza'||\n    w.role==='neighborhood resident'||w.role==='market shopper'||w.role==='market vendor'||w.role==='crosswalk';",
    'const seed=w.look??hash(w.id);',
    'for(const w of otherPeople)if(w.visible!==false&&!robots?.has(w.id))consider(w);',
  ], 'promenade/view.js (the riders)');
  inOrder(riders, ['export const ID_BASE=810000,ID_SPAN=90000;', 'id:ID_BASE+serial%ID_SPAN'], 'streetcar/riders/riders.mjs');
  inOrder(read('waterfront/streetcar/riders/index.mjs'), [
    'step(car,viewer=null){', 'const cab=car?{x:car.x,z:car.z,heading:car.heading,speed:car.speed??0}:null;',
    'state=stepRiders(model,state,{cars:streetcars.state.cars,cab,viewer:viewer??cab});',
    'people(){return publishRiders(model,state,streetcars.state.cars);},', 'reset(){state=initialRiders(model);},',
  ], 'streetcar/riders/index.mjs');
  inOrder(core, [
    'const others = crowd.passenger?.visible ? guests().concat(crowd.passenger) : guests();',
    'transit?.reset();', 'transitPeople = crowd && transit ? keepRiders(transit.people()) : NO_ONE;',
    'stepTransit();', 'stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);',
    'const transit = rails ? createStreetcarRiders({ alignment: rails, get state() { return rail; } }, { ground, stripTop: railStoneTop(curbs.segments) }) : null;',
    'const keepRiders = createStandIns();',
    'transit.step(car);', 'transitPeople = keepRiders(transit.people());',
  ], 'drive-core.mjs (the riders)');
  inOrder(core, [
    'for (const w of transitPeople) {', 'if (w.visible === false) continue;', 'if (d <= far) list.push({ w, d, index: lookOf(w.id) });',
    'list.sort((a, b) => (b.w.fall?.points ? 1 : 0) - (a.w.fall?.points ? 1 : 0) || a.d - b.d || a.w.id - b.w.id);',
  ], 'drive-core.mjs (the riders drawn)');
  assert.deepEqual(missed, [], 'lines of the game or of the app that have moved');
});

test('the people at the crosswalks are still made, stepped, given way to and drawn as main.js and crosswalks.mjs have them', async () => {
  const main = read('waterfront/main.js'), walks = read('waterfront/promenade/crosswalks.mjs'), core = read('visionos/core/drive-core.mjs');
  const people = read('visionos/core/people.mjs'), city = read('waterfront/city.js');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the game: made once the city has loaded (its breakables given their view), with the page's
  // people; those crossing given way to by the cab and the traffic, then stepped after the
  // traffic; among the crowd's guests; counted in the cab's way when it stalls; reset on a restart
  const { CROSSWALK_MAIN_LINES, CITY_BREAKABLES_LINE } = await import('../tools/game-crowd.mjs');
  inOrder(main, CROSSWALK_MAIN_LINES, 'main.js (made)');
  inOrder(city, [CITY_BREAKABLES_LINE], 'city.js');
  inOrder(main, [
    'const crossings = promenade && createCrosswalks({ world, route, curbs, markings, intersections, roadside: street });',
    'crossings?.reset();',
    'const movingPeople = crossings ? crossings.crossing.concat(promenade.state.crossing) : [];',
    'let pedestrianLimit = pedestrianSpeedLimit(car, movingPeople, 26.8);',
    'const people = [...(crossings?.crossing ?? []), ...(promenade?.state.people ?? [])]',
    'traffic.update(contacts, car, simTick, movingPeople, [], peopleNear, streetViewer);',
    'const streetClosed = Boolean(race.active() || multiplayer?.racing());',
    'crossings?.step(car, traffic.vehicles, simTick, streetClosed);',
    'streetcars.update(contacts, aboard ? null : car, railVehicles, driven);',
    'transit.step(car,streetViewer);',
    "guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people(),missions()?.people?.() ?? []);",
    'promenade.state.closed = streetClosed; promenade.state.fans = streetClosed && Boolean(race?.lined?.());',
    "promenade?.step(car,riding && fare ? {...fare, phase:'paused'} : fare,door.fraction,cab.boardPoint,parkLifeCode ? guests.concat(parkLifeCode.eventVisitors()) : guests,empty && Math.abs(car.speed) > 1 ? null : walking.player);",
  ], 'main.js (stepped)');
  inOrder(read('waterfront/race/index.js'), ['lined: () => Boolean(spectators && camera && course.opening),'], 'race/index.js lined');
  inOrder(read('waterfront/promenade/race-quiet.mjs'), ['export function raceQuiet(state,car){', 'if(!state.busy)return;', 'const amongFans=state.fans&&put&&Math.hypot(place.x-car.x,place.z-car.z)<FANS_M;'], 'promenade/race-quiet.mjs');
  inOrder(read('waterfront/promenade/crowd.mjs'), ['const cost=d+(k===side?0:4)+Math.abs(a)*.8+(u<-.1?(state.closed?12:3):0);', 'const canCross=()=>!(state.closed&&c.len>=4)&&crossingClear(v,car,c)', 'raceQuiet(state,car);'], 'promenade/crowd.mjs (a race has the street)');
  // -- crosswalks.mjs: what restoreCrosswalks leans on. A route with no rules makes no one and reads
  // no junction; the lists it returns are the ones its step and reset walk; reset stands each
  // walker where startPerson does from their id, site, path and pace; the step reads only the signals
  inOrder(walks, [
    'const FIRST_ID=700000;', 'const SPEEDS=[1.23,1.44,1.33];',
    'function hasWalkTime(controls,site,tick,seconds){',
    'function startPerson(id,site,path,index){',
    'export function createCrosswalks({world,route,curbs,markings,intersections,roadside}){',
    'const raw=new Map(markings.junctions.map(j=>[j.id,j]));', 'const sites=[],people=[],crossing=[],aside=[];',
    'for(const rule of intersections.forRoute(route)){',
    'function step(car,vehicles,tick,closed=false){', 'crossing.length=0;', 'for(const w of people){',
    "if(w.fall){if(w.phase==='crossing'){if(w.fall.phase!=='wait')crossing.push(w);else aside.push({x:w.x,z:w.z});}continue;}", 'if(closed||w.timer>0||(tick+w.id)%9!==0)break;',
    'if(!hasWalkTime(intersections.controls,w.site,tick,distance/w.pace+2))break;',
    'function reset(){', 'for(const w of people)Object.assign(w,startPerson(w.id,w.site,w.path,SPEEDS.indexOf(w.pace)));',
    'return {people,sites,crossing,aside,step,reset};',
  ], 'promenade/crosswalks.mjs');
  inOrder(people, [
    'export function restoreCrosswalks(entry, intersections) {',
    "world: null, route: null, curbs: null, markings: { junctions: [] }, roadside: null,",
    'intersections: { forRoute: () => [], controls: intersections.controls },',
    'made.sites.push(...sites);', 'made.people.push({ id: w.id, site: sites[w.site], path: w.path, pace: w.pace });', 'made.reset();',
  ], 'people.mjs restoreCrosswalks');
  // -- the core: made once with the people, on the drive's signals; reset on a new drive; those
  // crossing first in who is crossing; stepped after the traffic with its tick; among the guests
  // the crowd steps beside and the footsteps hear; counted in the stalled cab's way; drawn
  inOrder(core, [
    'const crossing = () => (!crowd ? NO_ONE : crossings ? crossings.crossing.concat(crowd.crossing) : crowd.crossing);',
    'const guests = () => (crossings ? crossings.people : NO_ONE).concat(transitPeople, trailLife ? trailLife.fliers : NO_ONE, places?.visitors?.() ?? NO_ONE, residents, missionPeople());',
    'const others = crowd.passenger?.visible ? guests().concat(crowd.passenger) : guests();',
    'for (const w of crossings.people) {', 'if (w.visible === false || index < 0) continue;', 'if (d <= far) list.push({ w, d, index });',
    'list.sort((a, b) => (b.w.fall?.points ? 1 : 0) - (a.w.fall?.points ? 1 : 0) || a.d - b.d || a.w.id - b.w.id);',
    'crosswalksMade = people?.crosswalks && streets?.intersections ? people.crosswalks(streets.intersections) : null;',
    'crossings = crowd ? crosswalksMade : null;', 'crossings?.reset();',
    'traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());',
    'const streetClosed = Boolean(race?.active());',
    'if (crossings) crossings.step(car, traffic.vehicles, tick + 1, streetClosed);',
    'stepRails(contacts);', 'stepTransit();',
    'crowd.closed = streetClosed;', 'crowd.fans = streetClosed && Boolean(stand && race?.openingRun());',
    'stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);',
  ], 'drive-core.mjs (the people at the crosswalks)');
  inOrder(core, [
    'const movingNow = moving();',
    'const everyone = [...(crossings?.crossing ?? NO_ONE), ...(crowd?.people ?? NO_ONE)].map((person) => ({ x: person.x, z: person.z, r: 0.35 }));',
  ], 'drive-core.mjs (the guided cab and the people at the crosswalks)');
  assert.deepEqual(missed, [], 'lines of the game or of the core that have moved');
});

test('the walkers of the side streets and the market are still made, stepped, listed, asked and kept clear of fixtures as main.js and the page\'s patio and bike-share layers have them', async () => {
  const main = read('waterfront/main.js'), walks = read('waterfront/promenade/neighborhood-walks.mjs'), shoppers = read('waterfront/promenade/ferry-shoppers.mjs');
  const bikeLayer = read('waterfront/bike-share-layer.js'), patioLayer = read('waterfront/patio-layer.js');
  const mirror = read('visionos/core/walkers.mjs'), core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`);
      else from = at + 1;
    }
  };
  // (a line of the page's layer that the core's mirror carries word for word, or with the layer's
  // names swapped for the core's)
  const mirrored = (layer, lines, what, swaps = []) => {
    inOrder(layer, lines, what);
    inOrder(mirror, lines.map((line) => swaps.reduce((l, [from, to]) => l.split(from).join(to), line)), `core/walkers.mjs (${what})`);
  };
  // -- main.js makes them over its kerb stream with the forecourt's apron and the layers' footprints,
  // steps them after the F line's riders and the shop doors, lists them among its guests, resets
  // them after the people at the crosswalks, and asks them first, before the traffic, what stands near
  const { WALKER_MAIN_LINES, PATIO_PLAN_LINES, BIKE_SHARE_LINES } = await import('../tools/game-walkers.mjs');
  for (const line of WALKER_MAIN_LINES) inOrder(main, [line], 'main.js');
  inOrder(main, ['crossings?.reset();', 'neighborhoodWalkers?.reset();'], 'main.js reset');
  inOrder(main, ['transitPeople=keepRiders(transit.people());', 'restaurant.step(DT,doorwayUsers);', WALKER_MAIN_LINES[4], WALKER_MAIN_LINES[5]], 'main.js step');
  inOrder(main, ['bikeShare?.update(camera.position);', 'patio?.update(camera.position);'], 'main.js frame');
  inOrder(read('waterfront/patio-layer.js'), PATIO_PLAN_LINES, 'patio-layer.js plan');
  inOrder(read('waterfront/bike-share-layer.js'), BIKE_SHARE_LINES, 'bike-share-layer.js stations');
  // -- the module: its shape, the ids a chunk's walks take (core/walkers.mjs walkerChunk reads them
  // back), what nearby gives (the core keeps the kept chunks' by `id`), and the market's people and
  // the resident blocks' with ids below them
  inOrder(walks, [
    'const id = 10_000_000 + 2 * ((chunk.cx + 512) * 1024 + chunk.cz + 512) + walks.length;',
    'export function createNeighborhoodWalkers(stream, world, { apronHeight, fixtures, main = null } = {}) {',
    'surroundings = fixtures().filter(f => Math.abs(f.x - focus.x) < 350 && Math.abs(f.z - focus.z) < 350);',
    'shoppers.step(focus, player, occupied, dt, visible);', 'return visible;',
    'function nearby(point) {', '.map((p) => ({ id: p.id, x: p.x, z: p.z, r: RADIUS, person: true }));',
    'return { step, reset, nearby };',
  ], 'neighborhood-walks.mjs');
  // (on a main street up to four more a chunk, numbered from 20 000 000; the core reads both back)
  inOrder(walks, ['const MAIN_WALKERS = 4;', 'export function localRoutes(chunk, world, main = null) {',
    'const base = 20_000_000 + MAIN_WALKERS * ((chunk.cx + 512) * 1024 + chunk.cz + 512), busy = [];',
    'if (clear) busy.push({ id: base + busy.length, segments, path });', 'return walks.concat(busy);',
    'locals.set(chunk, localRoutes(chunk, world, main).map(route => start(route, elapsed)));'], 'neighborhood-walks.mjs (main streets)');
  const { LOCAL_WALKER_IDS, walkerChunk, BIKE_PLAN_M } = await import('../core/walkers.mjs');
  assert.deepEqual({ ...LOCAL_WALKER_IDS }, { from: 10_000_000, perChunk: 2, span: 1024, shift: 512, mainFrom: 20_000_000, mainPerChunk: 4 });
  for (const [cx, cz, n] of [[0, 0, 0], [-60, -18, 1], [7, -31, 0], [-511, 511, 1]]) assert.equal(walkerChunk(10_000_000 + 2 * ((cx + 512) * 1024 + cz + 512) + n), `${cx},${cz}`);
  for (const [cx, cz, n] of [[0, 0, 0], [-60, -18, 3], [7, -31, 2], [-511, 511, 1], [511, -512, 3]]) assert.equal(walkerChunk(20_000_000 + 4 * ((cx + 512) * 1024 + cz + 512) + n), `${cx},${cz}`);
  assert.ok(shoppers.includes('let nextId = 760500;') && shoppers.includes('nextId = 760520;') && walkerChunk(760500) === null);
  const { RESIDENT_BLOCKS } = await import('../../waterfront/promenade/neighborhood-walks.mjs');
  assert.ok(RESIDENT_BLOCKS.every((b) => b.walks.every(([id]) => id < LOCAL_WALKER_IDS.from)), 'the resident blocks\' walkers are never taken for a chunk\'s');
  // -- the bike-share layer's placing, as the core's mirror has it (bike-share-layer.js replan, update, footprints)
  assert.ok(bikeLayer.includes('const PLAN_M = 260;') && BIKE_PLAN_M === 260);
  mirrored(bikeLayer, [
    'function replan(position) {', 'if (!stations.length) return;', 'const chunks = stream?.liveChunks?.() ?? [];',
    "const key = chunks.map((c) => c.key).sort().join(';') + '|' + Math.round(position.x / 64) + ',' + Math.round(position.z / 64);",
    'if (key === planKey) return;', 'planKey = key;', 'const segments = [];', 'for (const chunk of chunks) segments.push(...chunk.segments);',
    'for (const seg of routeSegments) if ((seg.a.x - position.x) ** 2 + (seg.a.z - position.z) ** 2 < (PLAN_M + 40) ** 2) segments.push(seg);',
    'const near = (st) => (st.x - position.x) ** 2 + (st.z - position.z) ** 2 < PLAN_M * PLAN_M;',
    'const plan = planBikeStations(segments, stations, { near, lengths });',
    'const keep = new Set();', 'for (const st of plan.stations) {', 'keep.add(st.id);', 'const old = placed.get(st.id);',
    'if (old && old.plan.file === st.file && Math.hypot(old.plan.x - st.x, old.plan.z - st.z) < 0.05) { old.laying = laying; continue; }',
    '// A station whose curb left the live chunks keeps its spot while it is still near.',
    'const drawn = new Set(chunks.map((c) => c.key));', 'const lost = ({ laying: then, plan: { station: { x, z }, len } }) => {', 'if (then === laying) return false;',
    'const reach = planReach(len), square = (at) => Math.floor(at / 64);',
    "for (let cx = square(x - reach); cx <= square(x + reach); cx++) for (let cz = square(z - reach); cz <= square(z + reach); cz++) if (!drawn.has(cx + ',' + cz)) return false;",
    'for (const [id, entry] of placed) if (!keep.has(id) && (!near(entry.plan) || lost(entry)))',
    'if (frame++ % 15 === 0) replan(position);',
    'placed: () => [...placed.values()].map((e) => e.plan),',
    'footprints() {', 'for (const { plan: st } of placed.values()) {',
    'const ux = Math.cos(st.yaw), uz = -Math.sin(st.yaw), n = Math.max(2, Math.ceil(st.len / 1.4));',
    'for (let i = 0; i <= n; i++) {', 'const a = -st.len / 2 + (st.len * i) / n;',
    "out.push({ x: st.x + ux * a, z: st.z + uz * a, reach: 1.1, kind: 'bike-share' });",
  ], 'bike-share-layer.js', [['PLAN_M', 'BIKE_PLAN_M']]);
  assert.ok(squash(bikeLayer).includes(squash("placed.set(st.id, { plan: st, laying, root, lod0: undefined, lod1: undefined });")) && mirror.includes('placed.set(st.id, { plan: st, laying });'));
  assert.ok(bikeLayer.includes("refresh() { planKey = ''; laying++; },") && mirror.includes("refresh() { planKey = ''; laying++; },"), 'the sidewalks laid again');
  assert.ok(/import \{ planBikeStations,[^}]*STATION_LENGTH_M \} from '\.\/bike-share-placements\.mjs';/.test(bikeLayer), 'the layer plans with the placements module the core imports');
  // -- the patio layer's placing (patio-layer.js inWall, level, write's check, update, footprints)
  mirrored(patioLayer, [
    'function inWall(p) {', 'if (!blocked) return false;', 'const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw), r = 0.15;',
    'const n = Math.max(1, Math.ceil((p.width - 2 * r) / 0.4));', 'const a = -p.width / 2 + r + ((p.width - 2 * r) * i) / n;',
    'if (blocked(p.x + tx * a, p.z + tz * a, r)) return true;',
    '// Sidewalk probe: every probe on stone, within 0.35 m of the centre\'s stone top.', 'function level(p) {',
    'if (p.floorY !== undefined) return p.floorY;', 'if (p.lane) {', 'const y = sidewalk(p.level.x, p.level.z);',
    'return y == null ? false : y - CURB_HEIGHT;',
    'const ys = p.probes.map((q) => sidewalk(q.x, q.z)), kerb = ys.slice(3);', 'if (kerb.some((y) => y == null)) return false;',
    'if (inWall(p)) { walled++; return false; }', 'const y = kerb[1];',
    'return ys.every((v) => v == null || Math.abs(v - y) < 0.35) ? y : false;',
    'function write(position) {', 'const d2 = (p.x - position.x) ** 2 + (p.z - position.z) ** 2;', 'if (d2 > PATIO_HIDE_M ** 2) continue;',
    'if (!placed.has(p.key) || placed.get(p.key) === false) { placed.set(p.key, level(p)); }',
    'dirty = false;',
    '// Failed probes are checked again on each write: curb chunks stream in as the camera moves.',
    'if (frame++ % 60 === 0) dirty = true;',
    'if (dirty || knocks?.moving() || (position.x - last.x) ** 2 + (position.z - last.z) ** 2 > 16) write(position);',
    'footprints() {', 'for (const p of plan) {', 'if (placed.get(p.key) === false) continue;',
    'const tx = Math.cos(-p.yaw), tz = Math.sin(-p.yaw), n = Math.max(1, Math.ceil(p.width / 1.2));',
    'const a = -p.width / 2 + (p.width * i) / n;',
    "out.push({ x: p.x + tx * a, z: p.z + tz * a, reach: Math.max(0.6, p.depth / 2) + 0.2, kind: 'patio' });",
  ], 'patio-layer.js', [['knocks?.moving()', 'moving?.()']]);
  // (a strike or a reset of the knockables dirties the layer; the rest of that block draws a struck group's pieces)
  inOrder(patioLayer, ['if (knocks && seen !== knocks.changes()) {', 'seen = knocks.changes(); dirty = true;', '// Failed probes are checked again on each write'], 'patio-layer.js update');
  inOrder(mirror, ['if (changes && seen !== changes()) { seen = changes(); dirty = true; }', '// Failed probes are checked again on each write'], 'core/walkers.mjs update');
  assert.ok(patioLayer.includes("import { PATIO_LOD_M, PATIO_HIDE_M } from './patio-placements.mjs';") && patioLayer.includes("import { CURB_HEIGHT } from './curbs.mjs';"));
  assert.ok(patioLayer.includes("import PLAN from './patio-plan.json';") && read('waterfront/patio-plan.mjs').includes('export const PATIO_PLAN = new URL(\'./patio-plan.json\', import.meta.url);'), 'the layer draws the plan made ahead, the file the record takes');
  assert.ok(squash(patioLayer).includes(squash('update(position) { if (disposed || !plan.length) return;')) && squash(mirror).includes(squash('update(position) { if (!plan.length) return;')));
  // (the layer writes after the camera moves past 4 m, once dirty or while a knocked thing moves; it
  // is dirty from the start, as its plan arrives, at a knock's change, and once a model loads as well: the core loads none;
  // since Dec 30 also by catchUp, which main.js asks before the loading photo goes, for sidewalks that came since the last
  // write: the drive has its whole slice from the start, so its first write finds them)
  assert.equal((patioLayer.match(/dirty = true/g) ?? []).length, 6, 'the patio layer is dirtied only as it starts (its let and its plan), by a knock, its frame count, a model load and catchUp');
  assert.ok(patioLayer.includes('if (y !== false) { placed.set(p.key, y); more = dirty = true; }'), 'patio-layer.js catchUp');
  assert.ok(patioLayer.includes('let plan = [], kit = null, disposed = false, dirty = true, frame = 0, lampOn = false, seen = 0;') && mirror.includes('let dirty = true, frame = 0, walled = 0, seen = 0;'));
  assert.ok(squash(patioLayer).includes(squash("models.set(kind, { near: meshesFor(near, false), far: meshesFor(far, true) }); dirty = true;")));
  // -- the core makes them once over its stream with main.js's sidewalk and the knockables, steps
  // them after the F line's riders, lists them among its guests, and updates the layers after the tick
  inOrder(core, [
    'const guests = () => (crossings ? crossings.people : NO_ONE).concat(transitPeople, trailLife ? trailLife.fliers : NO_ONE, places?.visitors?.() ?? NO_ONE, residents, missionPeople());',
    'crossings?.reset();',
    'walkersMade = people?.walkers && sides ? people.walkers({ stream: sides, world, routeSegments: curbs.segments, apronHeight: forecourt?.height,',
    'sidewalk: (x, z) => routeStoneTop(x, z) ?? sides.stoneTop(x, z), moving: () => knocks.moving(), changes: () => knocks.changes() }) : null;',
    'streetWalkers = crowd ? walkersMade : null;', 'streetWalkers?.reset();', 'residents = NO_ONE;',
    'stepTransit();', 'residents = streetWalkers ? streetWalkers.step(car, DT) : NO_ONE;',
    'if (crowd) hearFootsteps();', 'streetWalkers?.frame(car);',
  ], 'drive-core.mjs');
  inOrder(mirror, [
    'const fixtures = () => [...docks.footprints(), ...patios.footprints()];',
    'const walkers = createNeighborhoodWalkers(stream, world, { apronHeight, fixtures, main: record.main ? new Set(record.main) : null });',
    'people = walkers.step(car, car, null, dt).filter((p) => held(p.id));',
    'nearby: (point) => walkers.nearby(point).filter((o) => held(o.id)),',
    'docks.update(position);', 'patios.update(position);',
  ], 'core/walkers.mjs');
  assert.deepEqual(missed, [], 'lines of the game, its layers or the core that have moved');
});

test('the side streets\' kerbs are still streamed round the cab, felt by its tyres and drawn as roadside.js and main.js have them', () => {
  const main = read('waterfront/main.js'), roadside = read('waterfront/roadside.js'), core = read('visionos/core/drive-core.mjs');
  const sides = read('visionos/core/side-curbs.mjs'), slice = read('visionos/tools/export-slice.mjs'), scene = read('visionos/tools/export-scene.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the game: the curb view streams the side streets' kerbs (presidio-frontages curbRoads) with
  // the route and the junctions; its contact is the higher of the route's kerbs and the stream's;
  // a chunk is drawn only when it has strips
  inOrder(main, ['const pavement = await ((...given) => pieces(createCurbView(...given)))(', 'curbRoads(roads),', 'markings,', 'forecourt.strips,', 'const curb = presidio.contact(x, z) || pavement.contact(x, z);', 'curbs.stream.prime(car);'], 'main.js (made)');
  inOrder(roadside, ['const drawn=(segments)=>{const all=withEndRamps(segments,seg=>ferry.has(seg));return add(curbGeometry(all),all);};', 'drawn(routeCurbs.segments);',
    'const stream = createNeighborhoodCurbs(roads, world, {', 'route,', 'markings,', 'onAdd(chunk) {', 'return chunk.segments.length ? drawn(chunk.segments) : null;', 'contact: stream.contactWith(routeCurbs.contact), stream,'], 'roadside.js');
  // (the ramps at the open ends are drawn only: curbs.mjs withEndRamps, "tire contact keeps using `segments`")
  inOrder(read('waterfront/curbs.mjs'), ['export function withEndRamps(segments,skip=()=>false){', 'return ramps.length?segments.concat(ramps):segments;'], 'curbs.mjs');
  assert.ok(read('waterfront/curbs.mjs').includes('Drawing only: tire contact keeps using `segments`.'));
  inOrder(scene, ['const parts = curbParts(withEndRamps(segments, (seg) => ferry.has(seg)), mats, look, ferry);', 'const plain = withEndRamps(chunk.segments).filter((seg) => !dressedBy(seg));'], 'export-scene.mjs (the kerbs drawn with their ramps)');
  // -- streamed round the car first in each step, before the race's tick; and anew where a car is
  // made (a restart, a recovery), before its springs settle
  inOrder(main, ['curbs.stream.update(mode===\'intro\' && surveyViewer ? surveyViewer : worldHold.focus(walking.player ?? car));', 'pos = navigation.nearest(car.x, car.z);', 'race.tick({ car,'], 'main.js (step)');
  inOrder(main, ['function recoverCab(safePose, { rescue = false, cover = true, keepDriving = false } = {}) {', 'const moved = Math.hypot(p.x - car.x, p.z - car.z);', 'const put = makeCar(p.x,p.z,p.heading,p.y), road = outing?.deck?.(put), under = road ? levelRoad : tireHeight;',
    '({ car, suspension } = restingCar({ world: road?.world ?? world, car: put, suspension: restingSuspension(wheelSupports(put,under)), tireHeight: under, rideSurface: road?.rideSurface, dt: DT }));', 'if (moved > 1) curbs.stream.reset(car); else curbs.stream.prime(car);'], 'main.js (recoverCab)');
  inOrder(main, ['curbs.stream.prime(car);', '({ car, suspension } = restingCar({ world, car, suspension, tireHeight, dt: DT }));'], 'main.js (the page starts)');
  inOrder(main, ['function reset(s, targetRoute=route) {', 'car = spawnCab(world, navigation, s);', 'curbs.stream.reset(car);', 'suspension = restingSuspension(wheelSupports(car, tireHeight));'], 'main.js (reset)');
  // -- the core: the same stream over the slice's streets and the corners it carries, its contact
  // under the tyres, the cones and the road's feel, streamed in the same places
  inOrder(sides, ['return createNeighborhoodCurbs(curbRoads(sideCurbStreets(slice)), world, { route, markings: sideCurbMarkings(slice) });'], 'side-curbs.mjs');
  inOrder(core, [
    'const pavement = sides ? sides.contactWith(curbs.contact) : curbs.contact;',
    'const curb = presidioContact(x, z) || pavement(x, z);',
    'return shore === null ? kerbContact(x, z) || (rails ? islandContact(rails, x, z) : 0) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, kerbContact(x, z)) : shore.h;',
    'c.y = meshGroundHeight(world, c.x, c.z) + CONES.lift + kerbContact(c.x, c.z);',
    'car = { ...makeCar(pose.x, pose.z, pose.heading, ground(pose.x, pose.z)), speed };', 'if (start && sides) curbView(sides.reset(car), true);', 'suspension = restingSuspension(wheelSupports(car, tyre));',
    '({ car, suspension } = restingCar({ world, car, suspension, tireHeight: tyre, dt: DT }));', 'if (!start && sides) { if (moved > 1) curbView(sides.reset(car), true); else curbView(sides.prime(car)); }', 'place(startPose(), 0, true);',
    'function advance(raw, driver, auto = false) {', 'if (sides) curbView(sides.update(car));', 'if (race) race.before(',
    'const roadFeel = harness ? PAVEMENT : surface.sample(car, suspension, kerbContact);',
  ], 'drive-core.mjs');
  // -- the slice and the scene: the game's stream over the whole city, checked and drawn from
  inOrder(slice, ['const game = createNeighborhoodCurbs(curbRoads(roads), world, { route, markings });'], 'export-slice.mjs');
  const edgesTool = read('visionos/tools/park-edges.mjs');
  inOrder(edgesTool, ['const roads = curbRoads(loaded.roads);', 'const stream = createNeighborhoodCurbs(roads, loaded.world, { route: loaded.route, markings });'], 'park-edges.mjs cityCurbs');
  inOrder(scene, ['const curbs = await cityCurbs(), { stream, roads } = curbs;', 'if (!chunk.segments.length) continue;'], 'export-scene.mjs');
  assert.deepEqual(missed, [], 'lines of the game or of the core that have moved');
});

test('the aprons, pier floors, decks and platforms under the tyres are still main.js\'s, index.js\'s and site.js\'s', () => {
  const main = read('waterfront/main.js'), index = read('waterfront/south-waterfront/index.js'), pier39 = read('waterfront/pier39/site.js');
  const geometry = read('waterfront/marina-landmarks/geometry.js'), decks = read('visionos/core/decks.mjs'), core = read('visionos/core/drive-core.mjs');
  const three = readFileSync(new URL('../../node_modules/three/build/three.core.js', import.meta.url), 'utf8');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: what it builds the tyres' decks from, and its tyre height, word for word
  inOrder(main, [
    'const southWaterfront = await pieces(southWaterfrontSteps(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows: !low, benchModels: true }));',
    'const curbTop = stoneTop(routeCurbs.segments);', 'const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);',
    'function wheelDeck(x, z) {', 'return southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? streetcarPlatform(x, z);',
    'const curb = presidio.contact(x, z) || pavement.contact(x, z);', 'const deck = wheelDeck(x, z);',
    'return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);',
  ], 'main.js (the decks)');
  inOrder(main, ['const streetcarPlatform = platformTop(ground);'], 'main.js (Pier 39\'s streetcar stop)');
  const TYRE = [
    'const northPierHeight = (x,z) =>',
    'pier19ArchFloor(x,z,terrainGround) ?? pier19Floor(x,z,terrainGround) ??',
    'gableFloor(x,z,terrainGround) ?? pier17Floor(x,z,terrainGround) ??',
    'northApronFloor(x,z,terrainGround) ?? gateFloor(x,z,terrainGround) ??',
    'pierFifteenFloor(x,z) ?? northFloor(x,z) ?? fortMasonYard.edge(x,z) ?? peacePlazaTop(x,z);',
    'const highwayMedian = medianContact();',
    'const tireHeight = (x, z) => {', 'const apron = forecourt.tireHeight(x, z);', 'if (apron != null) return apron;',
    'const deck=northPierHeight(x,z) ?? westBluff?.deckAt(x,z);', 'if(deck!=null)return deck-ground(x,z)-CURB_BASE_LIFT;',
    'const shore = shoreContact(x, z, ground(x, z), CURB_BASE_LIFT);',
    'return shore === null ? curbs.contact(x, z) || streetcars.contact(x, z) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, curbs.contact(x, z)) : shore.h;',
  ];
  inOrder(main, TYRE, 'main.js (tireHeight)');
  // -- the core: the same, less the parts that lie nowhere near this course (decks.spec-node.mjs counts them)
  inOrder(decks, TYRE.slice(1, 5), 'decks.mjs (northPierHeight)');
  inOrder(decks, ['return createForecourt(routeCurbs, terrainGround, stoneTop(routeCurbs.segments));'], 'decks.mjs (the forecourt)');
  inOrder(core, [
    'const wheelDeck = (x, z) => southDeck?.(x, z) ?? platform?.(x, z) ?? null;',
    'const curb = presidioContact(x, z) || pavement(x, z);', 'const deck = wheelDeck(x, z);', 'return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);',
    'const forecourt = harness ? null : makeForecourt(curbs, terrainGround);', 'const pierFloor = northPierHeight(terrainGround);',
    'const apron = forecourt?.tireHeight(x, z);', 'if (apron != null) return apron;',
    'const deck = pierFloor(x, z) ?? bluffDeck(x, z);', 'if (deck != null) return deck - ground(x, z) - CURB_BASE_LIFT;',
    'const shore = shoreContact(x, z, ground(x, z), CURB_BASE_LIFT);',
    'return shore === null ? kerbContact(x, z) || (rails ? islandContact(rails, x, z) : 0) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, kerbContact(x, z)) : shore.h;',
    'if (places) { const bluff = places.deckAt ?? places.westBluff?.deckAt; if (bluff) bluffDeck = (x, z) => bluff(x, z) ?? null; }',
  ], 'drive-core.mjs');
  // (Aquatic Park's shore: site.mjs's shoreSurface and shoreContact, word for word in core/shore.mjs, and stands-site.mjs's
  // standSurface and inside, the cells tried through a grid in standSurface's order)
  const site = read('waterfront/aquatic-park/site.mjs'), stands = read('waterfront/aquatic-park/stands-site.mjs'), shore = read('visionos/core/shore.mjs');
  const fn = (text, head) => { const a = text.indexOf(head); assert.ok(a >= 0, head); return text.slice(a, text.indexOf('\n}\n', a)).split('\n').map((l) => l.trim()).filter(Boolean); };
  inOrder(shore, fn(site, 'export function shoreSurface(x, z) {').filter((l) => l !== 'const seating = standSurface(x,z);'), 'core/shore.mjs (shoreSurface)');
  inOrder(shore, fn(site, 'export function shoreContact(x, z, g, lift = 0) {'), 'core/shore.mjs (shoreContact)');
  inOrder(shore, fn(stands, 'function inside(x,z,ring){'), 'core/shore.mjs (inside)');
  inOrder(stands, ['cells.push({ring:serviceDrive,y:courtFloor});', 'cells.push(...coveredSkylights);', "cells.push(...standGardens.map(({ring,y})=>({ring,y,kind:'meadow'})));",
    'for(const {ring,y,kind=\'pavement\',bounds:[x0,z0,x1,z1]} of cells)', 'if(x>=x0&&x<=x1&&z>=z0&&z<=z1&&inside(x,z,ring))return {y,kind};'], 'stands-site.mjs (standSurface)');
  assert.ok(shore.includes('if(x>=x0&&x<=x1&&z>=z0&&z<=z1&&inside(x,z,ring))return {y,kind};') && shore.includes('const seating = standSurface(x,z);'));
  assert.ok(core.includes("import { shoreContact } from './shore.mjs';"));
  // -- index.js: the ramps, the surfaces and the deck height, which decks.mjs copies word for word
  const SOUTH = [
    'function boardingSurface(id, a, b, width) {', 'const {dx, dz, nx, nz, L} = frame(a,b);', 'const half = width / 2;',
    'const corner = ([x,z], side) => [x+side*nx*half,z+side*nz*half];', 'const polygon = [corner(a,-1),corner(b,-1),corner(b,1),corner(a,1)];',
    'id, polygon, top:Math.max(a[2],b[2]),', 'heightAt(x,z) {', 'const along=(x-a[0])*dx+(z-a[1])*dz, across=(x-a[0])*nx+(z-a[1])*nz;',
    'if(along < -1e-7 || along > L+1e-7 || Math.abs(across) > half+1e-7) return null;', 'return a[2]+(b[2]-a[2])*Math.max(0,Math.min(1,along/L));',
    'for (const {id,a,b,width} of plan.gangways) plan.walkable.push(boardingSurface(id+\'-ramp\',a,b,width));',
    'for (const fl of plan.floats) {', 'const hx=Math.sin(fl.heading)*fl.length/2, hz=-Math.cos(fl.heading)*fl.length/2;',
    'const a=[fl.x-hx,fl.z-hz,fl.top], b=[fl.x+hx,fl.z+hz,fl.top];', 'plan.walkable.push(boardingSurface(fl.id+\'-float\',a,b,fl.width));',
    'const surfaces = plan.greens.map(bed => ({poly:bed.polygon, top:bed.top, bed}));', 'for (const w of plan.walkable) {', 'if (w.strip) {',
    'const s = plan.strips.find((q) => q.id === w.id);',
    'for (let i = 1; i < s.outer.length; i++) surfaces.push({ poly: [s.outer[i - 1], s.outer[i], s.inner[i], s.inner[i - 1]], top: Math.max(s.top[i - 1], s.top[i]) });',
    '} else surfaces.push({ poly:w.polygon, top:w.top, heightAt:w.heightAt });',
  ];
  // (the deck under a point: the game's deck-bins.mjs deckTops over those surfaces, which the core imports)
  inOrder(index, ["import {deckTops} from './deck-bins.mjs';", ...SOUTH, 'const deckTop = deckTops(surfaces, lawnHeight);',
    'deckHeight(x, z) {', 'if (disposed || !Number.isFinite(x) || !Number.isFinite(z)) return null;', 'return deckTop(x, z);'], 'south-waterfront/index.js');
  inOrder(decks, ["import { deckTops } from '../../waterfront/south-waterfront/deck-bins.mjs';", ...SOUTH, 'return surfaces;', 'const deckTop = deckTops(surfaces, lawnHeight);',
    'if (!Number.isFinite(x) || !Number.isFinite(z)) return null;', 'return deckTop(x, z);'], 'decks.mjs (the south waterfront)');
  // -- Pier 39's platforms (site.js, three's lerp and clamp, geometry.js pointInRing)
  const PLATFORM = [
    'const platforms = [...grounds.stops.map(stop=>({...stop,lift:()=>stop.height})),{ring:ramp,lift:rampLift}];',
    // (since Dec 30 platformTop(ground), handed out before the plaza is built: main.js streetcarPlatform)
    'export const platformTop=(ground)=>(x,z)=>{', 'if(x< -1474||x> -1435||z< -1431||z> -1422)return null;',
    'for(const {ring,lift} of platforms)if(pointInRing(x,z,ring))return ground(x,z)+.225+lift(x,z);', 'return null;',
  ];
  const RAMP = ['const ramp = [[-1470.42,-1427.55],[-1461.47,-1426.04],[-1461.10,-1428.90],[-1470.10,-1430.06]];', 'const [landing,lowEnd] = ramp;',
    'const dx = lowEnd[0]-landing[0], dz = lowEnd[1]-landing[1];'];
  inOrder(pier39, [...RAMP, 'const rampLift = (x,z) => T.MathUtils.lerp(.864, .18,', 'T.MathUtils.clamp(((x-landing[0])*dx+(z-landing[1])*dz)/(dx*dx+dz*dz),0,1));', ...PLATFORM], 'pier39/site.js');
  inOrder(pier39, ["import { Builder, createMaterials, pointInRing, rgb } from '../marina-landmarks/geometry.js';", "import grounds from './grounds.json' with {type:'json'};"], 'pier39/site.js (imports)');
  inOrder(decks, [...RAMP, 'const rampLift = (x,z) => lerp(.864, .18,', 'clamp(((x-landing[0])*dx+(z-landing[1])*dz)/(dx*dx+dz*dz),0,1));', ...PLATFORM.slice(0, 1), ...PLATFORM.slice(2)], 'decks.mjs (Pier 39)');
  inOrder(three, ['function clamp( value, min, max ) {', 'return Math.max( min, Math.min( max, value ) );', 'function lerp( x, y, t ) {', 'return ( 1 - t ) * x + t * y;'], 'three.core.js');
  inOrder(decks, ['const lerp = (x, y, t) => (1 - t) * x + t * y;', 'const clamp = (value, min, max) => Math.max(min, Math.min(max, value));'], 'decks.mjs (lerp, clamp)');
  const RING = ['export function pointInRing(x, z, ring) {', 'let inside = false;', 'for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {',
    'const [xi, zi] = ring[i], [xj, zj] = ring[j];', 'if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;', 'return inside;'];
  inOrder(geometry, RING, 'marina-landmarks/geometry.js');
  inOrder(decks, [RING[0].replace('export ', ''), ...RING.slice(1)], 'decks.mjs (pointInRing)');
  assert.deepEqual(missed, [], 'lines of the game or of the core that have moved');
});

test('the cab still goes into the bay, bursts, is put back ashore, flashes and splashes as main.js, water-crash-view.js and street-audio.js have it', () => {
  const main = read('waterfront/main.js'), view = read('waterfront/water-crash-view.js'), audio = read('waterfront/street-audio.js');
  const voices = read('waterfront/contact-effects/voices.js'), core = read('visionos/core/drive-core.mjs');
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/WaterSplash.swift'), app = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: the decks over the water, the water's level, a dry place for the cab, and its step
  inOrder(main, [
    'const waterCrash=createWaterCrash(), drawWaterCrash=createWaterCrashView(scene);', 'function deckAt(x,z) {',
    'return northPierHeight(x,z) ?? pierFloor(x,z) ?? westBluff?.deckAt(x,z) ?? southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z)',
    '?? streetcarPlatform(x,z) ?? wharfHeight(x,z) ?? harborGrade.model.deckAt(x,z) ?? fourthDeckHeight(x,z);',
    'const levelAt=(x,z)=>waterLevel(world,x,z,deckAt);', 'const clearSpawn=(x,z,heading)=>dryCabPose(world,ground,levelAt,nearbyObjects,x,z,heading);',
  ], 'main.js (the water)');
  inOrder(main, [
    'function step() {', 'const safe=waterCrash.advance(DT);', 'if(safe)keepDrivingKeys(keys,controls,()=>recoverCab(safe));', 'const crashPhase=waterCrash.info().phase;', "if(crashPhase==='burst')return;",
    // (since Dec 30 none on an outing's deck, `deck = outing?.deck?.(car)`: the drive has no outings, deck null)
    "if(crashPhase==='driving' && !walking.player && !deck) {", 'const entry=waterEntry(car,DT,levelAt);', 'if(entry) {',
    'const onFare=Boolean(fareTarget(fare));', 'const spawn=crashSpawn(entry,clearSpawn,()=>recoveryPose(car,roads,world,ground,nearbyObjects),onFare);', 'if(waterCrash.begin(entry,spawn)) {',
    'if(onFare && !riding) fare=chargeWaterCrash(fare);', 'streetAudio?.horn(false);', 'streetAudio?.waterBurst();', 'return;',
    "if(mode==='driver' && !walking.player && !deck) {", 'const rescue=beachRescuePose(car,roads,ground,world,nearbyObjects);', 'if(rescue)keepDrivingKeys(keys,controls,()=>recoverCab(rescue));',
  ], 'main.js (step)');
  inOrder(read('waterfront/water-crash.mjs'), ['export function crashSpawn(hit,clearPose,street,onFare) {', 'return (onFare ? street() : null) ?? respawnNearWater(hit,clearPose) ?? (onFare ? null : street());'], 'water-crash.mjs');
  inOrder(read('waterfront/taximeter.mjs'), ['export const WATER_CRASH_CENTS = 500;', 'export function chargeWaterCrash(fare) {'], 'taximeter.mjs');
  inOrder(main, ["body: { obstacles: (p) => [...nearbyObjects(p), ...beachCarBarrier(p)],", 'point => [...nearbyObjects(point), ...beachCarBarrier(point), ...people]);',
    'const obstacles = parkedHere || aboard ? [] : wrecks.clear(deck ? traffic.nearby(car) : knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person), ...beachCarBarrier(car),'], "main.js (the beach's barrier)");
  inOrder(main, ['function nearbyObjects(point, onFoot = false) {', 'const level = onLevel(point, ground);',
    'return [...(level ? things.filter(level) : things), ...(race?.obstacles(point) ?? []), ...(multiplayer?.obstacles(point) ?? [])];'], 'main.js nearbyObjects (the highway\'s levels)');
  inOrder(main, ['const crash=waterCrash.info();', '(riding ? riding.view : cab).setVisible(crash.visible && !outing?.drive);', 'drawWaterCrash(crash);'], 'main.js (drawn)');
  // -- the core: the same, less the decks that lie nowhere near this course (water.spec-node.mjs counts them)
  inOrder(core, [
    'const deckAt = (x, z) => pierFloor(x, z) ?? scottPierFloor(x, z) ?? bluffDeck(x, z) ?? southDeck?.(x, z) ?? platform?.(x, z) ?? wharfHeight(x, z) ?? (harbor ? harbor.model.deckAt(x, z) : null);',
    'const levelAt = harness || !world.walls?.shore ? () => null : (x, z) => waterLevel(world, x, z, deckAt);',
    'const clearSpawn = (x, z, heading) => dryCabPose(world, ground, levelAt, around, x, z, heading);',
    'const safe = waterCrash.advance(DT);', 'if (safe) putAshore(safe);', 'const phase = waterCrash.info().phase;', "if (phase === 'burst') return true;",
    "if (phase !== 'driving') return false;", 'const entry = waterEntry(car, DT, levelAt);',
    'const rescue = harness ? null : beachRescuePose(car, roads, ground, world, around);', 'if (rescue) putAshore(rescue, false);',
    'const onFare = Boolean(shift?.target());', 'const spawn = crashSpawn(entry, clearSpawn, () => recoveryPose(car, roads, world, ground, around), onFare);',
    'if (!waterCrash.begin(entry, spawn)) return false;', 'if (onFare) shift.chargeWater();',
  ], 'drive-core.mjs');
  inOrder(core, ["street: harness ? null : (point) => around(point).concat(beachCarBarrier(point)),",
    'const beach = harness ? [] : beachCarBarrier(car);',
    'let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []), ...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car), ...beach].filter((c) => !c.knock);',
    // (main.js nearbyObjects: on the highway's deck or in its tunnel, only what is on the car's own level; the beach's barrier
    // comes after nearbyObjects there)
    'const level = harness ? null : onLevel(car, ground);', 'if (level) obstacles = obstacles.filter((o) => beach.includes(o) || level(o));',
    'const open = clearTourLane(way, near.s, stop, world, ground, (point) => [...around(point), ...beachCarBarrier(point), ...everyone]);'], "drive-core.mjs (the beach's barrier)");
  inOrder(read('visionos/core/fare-session.mjs'), ['chargeWater: () => { fare = chargeWaterCrash(fare); },'], 'fare-session.mjs');
  // -- the splash's sound: street-audio.js's waterBurst (the clip is voices.js's recipe as rendered: capture-contact-synth.mjs --check)
  inOrder(audio, ["waterBurst() { if(audible()) voices.hit({kind:'splash',level:.76,speed:12},ctx.currentTime,{inCar}); },"], 'street-audio.js');
  const gains = voices.slice(voices.indexOf('const KIND_GAIN'), voices.indexOf('};', voices.indexOf('const KIND_GAIN')));
  assert.ok(gains.length > 20 && !/\bsplash\s*:/.test(gains), 'a splash has no level of its own in KIND_GAIN: the clip carries the other kinds\' level');
  // -- the view, which the kit's WaterSplash mirrors number for number (and reference-splash.json holds to the view's own draw)
  inOrder(view, [
    'const root=new T.Group(), sphere=new T.IcosahedronGeometry(1,2);',
    'const core=cloud(0xffdf73), stem=cloud(0xf57819);', 'const lobes=Array.from({length:10},(_,i)=>cloud(i%2?0xff9b28:0xfd5916));',
    'const ring=new T.Mesh(new T.TorusGeometry(1,.029,8,64),new T.MeshBasicMaterial({color:0xbbeaff,transparent:true,depthWrite:false}));',
    'ring.rotation.x=Math.PI/2;root.add(ring);', 'const hot=new T.Color(),smoke=new T.Color(0x594a48);',
    'root.visible=Boolean(event) && age<1.98;', 'root.position.set(event.hit.x,event.hit.y+.16,event.hit.z);',
    'const t=age, swell=1-Math.exp(-5*t),fade=Math.min(1,Math.max(0,(1.98-t)/.9));',
    'ring.scale.setScalar(1+8.2*t);ring.material.opacity=Math.max(0,.88-t*.60);',
    'core.position.y=1+1.2*t;core.scale.setScalar(.65+2.4*swell);core.material.opacity=Math.max(0,1-t/.85);',
    'stem.position.y=1.3+1.5*t;stem.scale.set(.75+swell,1.1+1.85*t,.75+swell);stem.material.opacity=.88*fade;',
    'const a=i*2.39996,r=(i<7?2.35:1.05)*swell;', 'mesh.position.set(Math.sin(a)*r,1.4+4.1*t+(i>=7?.65:0)+.3*Math.sin(i*2.1),Math.cos(a)*r);',
    'mesh.scale.set(1.55*swell+.3,1.18*swell+.28,1.55*swell+.3);',
    'mesh.material.color.copy(hot.setHex(i%2?0xffaa3e:0xff5d13)).lerp(smoke,Math.min(1,t*.87));', 'mesh.material.opacity=.95*fade;',
  ], 'water-crash-view.js');
  inOrder(kit, [
    'public static let shownFor = 1.98', 'public static let lift = 0.16', 'public static let lobeCount = 10',
    'let swell = 1 - exp(-5 * t), fade = min(1, max(0, (shownFor - t) / 0.9))',
    'out.append(Part(position: SIMD3(0, 1 + 1.2 * t, 0), scale: SIMD3(repeating: 0.65 + 2.4 * swell),', 'color: coreColor, opacity: max(0, 1 - t / 0.85), ring: false))',
    'out.append(Part(position: SIMD3(0, 1.3 + 1.5 * t, 0), scale: SIMD3(0.75 + swell, 1.1 + 1.85 * t, 0.75 + swell),', 'color: stemColor, opacity: 0.88 * fade, ring: false))',
    'let cooled = min(1, t * 0.87)', 'let a = Double(i) * 2.39996, r = (i < 7 ? 2.35 : 1.05) * swell', 'let hot = i % 2 == 1 ? lobeOddColor : lobeEvenColor',
    'let y = 1.4 + 4.1 * t + (i >= 7 ? 0.65 : 0) + 0.3 * sin(Double(i) * 2.1)', 'out.append(Part(position: SIMD3(sin(a) * r, y, cos(a) * r),',
    'scale: SIMD3(1.55 * swell + 0.3, 1.18 * swell + 0.28, 1.55 * swell + 0.3),', 'color: hot + (smokeColor - hot) * cooled, opacity: 0.95 * fade, ring: false))',
    'out.append(Part(position: .zero, scale: SIMD3(repeating: 1 + 8.2 * t), color: ringColor, opacity: max(0, 0.88 - t * 0.60), ring: true))',
    'public static let coreColor = linear(0xffdf73)', 'public static let stemColor = linear(0xf57819)', 'public static let lobeEvenColor = linear(0xff5d13)',
    'public static let lobeOddColor = linear(0xffaa3e)', 'public static let smokeColor = linear(0x594a48)', 'public static let ringColor = linear(0xbbeaff)',
  ], 'WaterSplash.swift');
  // -- the app hides the cab as main.js does (but for the flashes, with Dim Flashing Lights on)
  inOrder(app, ['var hidden = frame.cabHidden', 'if hidden, frame.waterPhase == .ashore, Self.dimFlashingLights { hidden = false }'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game or of the core that have moved');
});

test('the cab still grinds along walls, cars, streetcars and posts as voices.js synthesises it, and knocks inside the grind', async () => {
  const { GRIND } = await import('../core/drive-core.mjs');
  const voices = read('waterfront/contact-effects/voices.js'), audio = read('waterfront/street-audio.js'), core = read('visionos/core/drive-core.mjs');
  const app = read('visionos/FogCityVision/Sources/ContactAudio.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const num = (v) => String(v).replace(/^0\./, '0.');
  // -- the levels the core mirrors (GRIND.gain, otherGain), and no level of its own for a knock
  inOrder(voices, [`const SCRAPE_GAIN = { ${Object.entries(GRIND.gain).map(([k, v]) => `${k}: ${num(v)}`).join(', ')} };`], 'voices.js (levels)');
  const gains = voices.slice(voices.indexOf('const KIND_GAIN'), voices.indexOf('};', voices.indexOf('const KIND_GAIN')));
  assert.ok(gains.length > 20 && !/\bknock\s*:/.test(gains), 'a knock has no level of its own in KIND_GAIN: the clip carries the other kinds\' level');
  // -- a scrape each tick: the floor on a kerb plays the recording, anything else the synthesised grind
  inOrder(voices, [
    'function scrape(state, when = ctx.currentTime, { inCar = false } = {}) {',
    "const loop = underbodyLoop(state), buffer = loop && samples?.get('underbody-scrape');", 'if (buffer) {', 'followLoop(loop, buffer, state, when, inCar);', 'return;',
    'if (looper) endLoop(when);', 'synthScrape(state, when, inCar);',
  ], 'voices.js (scrape)');
  // -- the grind: how it ends, changes material, how loud, its rate and band, and the knock inside it
  inOrder(voices, [
    'function synthScrape(state, when, inCar) {', 'if (!state) {', 'if (scraper && !scraper.fading) {',
    `scraper.level.gain.setTargetAtTime(0, when, ${num(GRIND.fade)});`, `scraper.stopAt = when + ${num(GRIND.stop)};`,
    'if (scraper && (scraper.material !== state.material || scraper.fading)) {', `scraper.level.gain.setTargetAtTime(0, when, ${num(GRIND.swap)});`,
    'for (const s of scraper.sources) s.stop(when + 0.2);', 'if (!scraper) scraper = startScrape(state.material, when);',
    `clamp01(state.gain ?? 1) * (SCRAPE_GAIN[state.material] ?? ${num(GRIND.otherGain)}) * clamp01(0.18 + speed / 16) * (0.45 + 0.55 * clamp01(state.pressure));`,
    's.level.gain.setTargetAtTime(loud, when, 0.03);', 's.grind.playbackRate.setTargetAtTime(0.55 + speed / 14, when, 0.05);',
    's.band.frequency.setTargetAtTime(s.base + s.slope * speed, when, 0.05);',
    `if (state.pulse > ${num(GRIND.knockAbove)}) hit({ kind: '${GRIND.knockKind}', level: 1, gain: clamp01(state.pulse / 1.2) * loud * 1.6, pan: state.pan, behind: state.behind, speed: state.pulse }, when, { inCar });`,
    'function startScrape(material, when) {', 'grind.buffer = grit;', 'grind.loop = true;',
    "base: material === 'concrete' ? 620 : material === 'steel' ? 1050 : 1450,", "slope: material === 'concrete' ? 55 : 85,",
  ], 'voices.js (the grind)');
  // -- the knock's band is the voice's throw of the dice, seeded from the speed it is given (capture-contact-synth.mjs KNOCK_THROWS)
  inOrder(voices, [
    'let seed = (Math.round((event.speed ?? 1) * 997) ^ (started * 2654435761)) >>> 0 || 1;',
    'knock(k, t) {', "k.noise(t, 'bandpass', 900 + 500 * k.rand(), 2, 0.018, 0.8);",
  ], 'voices.js (the knock)');
  // -- street-audio.js hands each tick's scrape to the voices after its hits
  inOrder(audio, ['const { events, scrape } = impacts.update({ before, car, prevSusp, susp, contacts, obstacles, viewer, inCar });',
    'for (const event of events) voices.hit(event, ctx.currentTime, { inCar });', 'voices.scrape(scrape, ctx.currentTime, { inCar });'], 'street-audio.js');
  // -- the core: the same choice each tick
  inOrder(core, ['const heard = impacts.update({ before, car, prevSusp: previousSuspension, susp: suspension, contacts, obstacles, viewer: null, inCar: true });',
    'scrapeLoop = underbodyLoop(heard.scrape);', 'grind = scrapeLoop ? null : grindOf(heard.scrape, grind);', 'if (grind?.knock) events.push(grind.knock);'], 'drive-core.mjs');
  // -- the app fades a loop out as the voice does (the scene carries GRIND.fade, .stop and .swap)
  inOrder(app, [
    'old.controller.fade(to: ContactSound.floorDecibels, duration: 3 * grind.swap)', 'grindsFading.append((controller: old.controller, stopIn: 0.2))',
    'old.controller.fade(to: ContactSound.floorDecibels, duration: 3 * grind.fade)', 'grindsFading.append((controller: old.controller, stopIn: grind.stop))',
  ], 'ContactAudio.swift');
  assert.deepEqual(missed, [], 'lines of the game or of the core that have moved');
});

test('the ghost of the best run is still raced, kept, placed, drawn and worded as main.js and waterfront/ghost have it', async () => {
  const { GHOST_LOOK } = await import('../tools/export-scene.mjs');
  const { GHOST_CHOICES, DEFAULT_GHOST_CHOICE, GHOST_KEY } = await import('../../waterfront/ghost/run.mjs');
  const main = read('waterfront/main.js'), index = read('waterfront/ghost/index.js'), view = read('waterfront/ghost/view.js');
  const run = read('waterfront/ghost/run.mjs'), session = read('visionos/core/race-session.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  const app = read('visionos/FogCityVision/Sources/GhostCar.swift'), panels = read('visionos/FogCityVision/Sources/Panels.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const num = (v) => String(v).replace(/^0\./, '.');
  const hex2 = (a) => Math.round(a * 255).toString(16).padStart(2, '0');
  const { tag, line } = GHOST_LOOK;
  // -- main.js: the ghosts made with the race, ticked after it with its car, drawn after it with the camera
  inOrder(main, ["import { attachGhosts } from './ghost/index.js';", "const made = { ghosts(it) { ghosts = it; },", 'made.ghosts(attachGhosts({ scene, race }));',
    'race.tick({ car, horn: horn && !hornHeld && !(padHonk && race.resultUp()),', 'ghosts?.tick(car);',
    'race.frame(dt, accumulator / DT,', 'ghosts?.frame(accumulator / DT, camera.position);'], 'main.js');
  inOrder(session, ['ghosts.tick(car);', 'return state.phase;', 'ghosts.frame(1, car);'], 'race-session.mjs');
  // -- index.js: the race over the shelf, its view and its line; the line's pill and colours
  inOrder(index, [
    `font: 600 11px/1 Menlo, monospace; color: ${line.colour}; background: ${line.fill}${hex2(line.fillAlpha)}; border: 1px solid ${line.colour}${hex2(line.edgeAlpha)}; border-radius: 999px; }`,
    `#race-ghost.ahead { color: ${line.ahead}; border-color: ${line.ahead}${hex2(line.edgeAlpha)}; } #race-ghost.behind { color: ${line.behind}; border-color: ${line.behind}${hex2(line.edgeAlpha)}; }`,
    'if (k !== tone) { span.className = k ?? \'\'; tone = k; }',
    'const shelf = createGhostShelf(storage);',
    'const ghosts = createGhostRace({ race, shelf, view, line: createGhostLine(), board: () => client });'], 'ghost/index.js');
  // -- run.mjs: the shelf's key, choices and how its choice is read (the app's GhostShelf reads it so)
  inOrder(run, [
    "return v && typeof v === 'object' && v.runs && typeof v.runs === 'object' ? v : { choice: DEFAULT_GHOST_CHOICE, runs: {} };",
    'get choice() { const { choice } = read(storage); return GHOST_CHOICES.some((c) => c.id === choice) ? choice : DEFAULT_GHOST_CHOICE; },',
  ], 'ghost/run.mjs');
  inOrder(kit('DriveFields.swift'), [
    // (the car's place: view.js update)
    'public var matrix: simd_float4x4 { translation(x, y + lift, z) * rotationY(-heading) * rotationX(pitch) }',
    `public static let key = "${GHOST_KEY}"`,
    `public static let choices = [${GHOST_CHOICES.map((c) => `"${c.id}"`).join(', ')}]`,
    `public static let defaultChoice = "${DEFAULT_GHOST_CHOICE}"`,
    'shelf["runs"] is [String: Any],', 'let choice = shelf["choice"] as? String, choices.contains(choice) else { return defaultChoice }',
  ], 'DriveFields.swift');
  // -- view.js: the car's material and model, its place, the tag's canvas, size and place, what shows when
  inOrder(view, [
    `const material = new T.MeshStandardMaterial({ color: GHOST_VIEW.colour, emissive: GHOST_VIEW.glow, roughness: ${num(GHOST_LOOK.roughness)}, metalness: ${GHOST_LOOK.metalness},`,
    'transparent: true, opacity: GHOST_VIEW.opacity, depthWrite: false });',
    `canvas.width = ${tag.canvas[0]}; canvas.height = ${tag.canvas[1]};`, `tag.scale.set(${tag.width}, ${num(tag.height)}, 1);`,
    'const car = (tiers.mid ?? tiers.near ?? tiers.far).clone(true);',
    'car.traverse((o) => { if (o.isMesh) { o.material = material; o.castShadow = false;',
    'group.visible = loaded && d > GHOST_VIEW.near && d < GHOST_VIEW.hide;',
    'group.position.set(pose.x, pose.y + fleetDrawLift(pose.x, pose.z), pose.z);',
    "group.rotation.set(pose.pitch ?? 0, -pose.heading, 0, 'YXZ');",
    'tag.visible = loaded && d > GHOST_VIEW.tagFrom && d < GHOST_VIEW.tagTo;',
    `tag.position.set(pose.x, pose.y + ${tag.lift}, pose.z);`,
  ], 'ghost/view.js');
  assert.equal(tag.band[2], tag.canvas[0], 'the band runs across the canvas');
  inOrder(view, [
    'function tagTexture(canvas, text) {', 'g.clearRect(0, 0, canvas.width, canvas.height);',
    `g.fillStyle = 'rgba(${tag.bandColour.map(num).join(',')})'; g.fillRect(${tag.band[0]}, ${tag.band[1]}, canvas.width, ${tag.band[3]});`,
    `g.fillStyle = '${tag.barColour}'; g.fillRect(${tag.bar.join(', ')});`,
    `g.fillStyle = '${tag.textColour}'; g.font = '${tag.textWeight} ${tag.textSize}px system-ui, sans-serif'; g.textBaseline = 'middle';`,
    `g.fillText(text, ${tag.textX}, ${tag.textY}, canvas.width - ${tag.canvas[0] - tag.textMax});`,
  ], 'ghost/view.js (tag)');
  // -- the app draws them so
  inOrder(kit('SceneData.swift'), [
    'public func colour(tone: String?) -> String { tone == "ahead" ? ahead : tone == "behind" ? behind : colour }',
    'public var near: Double?', 'let nearest: Double = near ?? 0', 'return d > nearest && d < hide',
    'public func tagShows(distance d: Double) -> Bool { d > tagFrom && d < tagTo }',
  ], 'SceneData.swift');
  inOrder(app, [
    'car.forEachModel { $0.components.set(DynamicLightShadowComponent(castsShadow: false)) }',
    'let d = hypot(pose.x - eye.x, pose.z - eye.z)', 'let shown = view.shows(distance: d)',
    'if shown { car.transform = Transform(matrix: pose.matrix) }',
    'let tagged = !self.label.isEmpty && view.tagShows(distance: d)',
    'if tagged { tag.position = SIMD3(Float(pose.x), Float(pose.y + view.tag.lift), Float(pose.z)) }',
    'g.fill(rect(tag.band))', 'g.fill(rect(tag.bar))',
    '.font: UIFont.systemFont(ofSize: tag.textSize, weight: weight),',
    'g.translateBy(x: tag.textX, y: tag.textY)', 'if wide.width > tag.textMax { g.scaleBy(x: tag.textMax / wide.width, y: 1) }',
    'words.draw(at: CGPoint(x: 0, y: -wide.height / 2))',
  ], 'GhostCar.swift');
  inOrder(panels, [
    'let words = Color(hex: look.colour(tone: race.ghostTone))',
    '.background(Capsule().fill(Color(hex: look.fill).opacity(look.fillAlpha)))',
    '.overlay(Capsule().stroke(words.opacity(look.edgeAlpha), lineWidth: 1))',
  ], 'Panels.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core or the app that have moved');
});

// figures.js person, limb, framed, ball and put as FanFigure.pieces (Fans.swift) copied them (squashed, SHA-256, first 16 digits)
const FANS_PERSON_HASH = 'a7789aa1263f1ccd';

test('the opening race\'s fans are still picked, posed, held up and drawn as fans-view.js, race/index.js and figures.js have them', async () => {
  const { FAN_VIEW, FAN_CHEER, FAN_CARD, FAN_PARTS } = await import('../core/fans.mjs');
  const { FAN_FINISH } = await import('../tools/export-scene.mjs');
  const view = read('waterfront/race/fans-view.js'), index = read('waterfront/race/index.js'), figures = read('waterfront/park-life/figures.js');
  const core = read('visionos/core/fans.mjs'), session = read('visionos/core/race-session.mjs'), driveCore = read('visionos/core/drive-core.mjs');
  const exporter = read('visionos/tools/export-fans.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  const app = read('visionos/FogCityVision/Sources/RaceFans.swift'), drive = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const num = (v) => String(v).replace(/^0\./, '.');
  const body = (text, start, end) => {
    const from = text.indexOf(start);
    return from < 0 ? '' : text.slice(from, text.indexOf(end, from + start.length));
  };
  const c = FAN_CARD;
  // -- fans-view.js: the card's recipe (makeCard), how it is held (holdCard), who each fan is (member),
  // the view's budget, reach and choice, and what the frame poses and draws
  inOrder(view, [
    `const PAPER = [${c.paper.map((p) => `'${p}'`).join(', ')}];`,
    `canvas.width = ${c.canvas[0]}; canvas.height = ${c.canvas[1]};`,
    'ctx.fillStyle = PAPER[SIGNS.indexOf(text) % PAPER.length];', `ctx.fillRect(0, 0, ${c.canvas[0]}, ${c.canvas[1]});`,
    `ctx.fillStyle = ctx.strokeStyle = '${c.ink}';`, `ctx.lineWidth = ${c.line};`, `ctx.strokeRect(${c.border.join(', ')});`,
    "ctx.textAlign = 'center';", `ctx.font = '${c.font.weight} ${c.font.px}px ${c.font.family}';`,
    `text.split('\\n').forEach((line, i) => ctx.fillText(line, ${c.centre}, ${c.baseline} + ${c.leading} * i, ${c.maxWidth}));`,
    'texture.colorSpace = T.SRGBColorSpace;',
    `const paper = new T.PlaneGeometry(${c.size[0]}, ${num(c.size[1])}).translate(0, ${num(c.lift)}, 0);`,
    'const card = new T.Mesh(paper, new T.MeshLambertMaterial({ map: texture }));',
    `card.add(new T.Mesh(paper, new T.MeshLambertMaterial({ side: T.BackSide, color: '${c.back}' })));`,
  ], 'fans-view.js makeCard');
  assert.equal(squash(body(view, 'function holdCard(card, e, { wrL: l, wrR: r }) {', 'function member(f)')), squash(`function holdCard(card, e, { wrL: l, wrR: r }) {
  const x = (l[0] + r[0]) / 2, z = (l[2] + r[2]) / 2 - ${num(c.ahead)};
  const c = Math.cos(e.wh), s = Math.sin(e.wh);
  card.position.set(e.wx + c * x - s * z, e.wy + (l[1] + r[1]) / 2, e.wz + s * x + c * z);
  const dx = r[0] - l[0], dz = r[2] - l[2];
  card.rotation.set(0, Math.PI - e.wh - Math.atan2(dz, dx), Math.atan2(l[1] - r[1], Math.hypot(dx, dz)), 'YXZ');
  card.visible = true;
}`), 'fans-view.js holdCard: compare core/fans.mjs holdCard');
  inOrder(core, [
    'const x = (l[0] + r[0]) / 2, z = (l[2] + r[2]) / 2 - FAN_CARD.ahead;', 'const c = Math.cos(e.wh), s = Math.sin(e.wh);',
    'const position = [e.wx + c * x - s * z, e.wy + (l[1] + r[1]) / 2, e.wz + s * x + c * z];', 'const dx = r[0] - l[0], dz = r[2] - l[2];',
    'return { position, yaw: Math.PI - e.wh - Math.atan2(dz, dx), roll: Math.atan2(l[1] - r[1], Math.hypot(dx, dz)) };',
  ], 'core/fans.mjs holdCard');
  // (the exporter's member is the view's, word for word)
  const member = (text, start) => squash(body(text, start, '\n}') + '\n}');
  assert.equal(member(exporter, 'export function member(f) {').replace('export function', 'function'), member(view, 'function member(f) {'),
    'fans-view.js member: copy it into export-fans.mjs again and re-export');
  inOrder(view, [
    "const light = low || matchMedia('(pointer: coarse)').matches;",
    `const budget = light ? ${FAN_VIEW.light.budget} : ${FAN_VIEW.full.budget}, reach = light ? ${FAN_VIEW.light.reach} : ${FAN_VIEW.full.reach};`,
    'root.visible = active;', 'if (!active) {', 'return;', 'time += dt;',
    'occupied = furniture && furnitureBlocksFans(furniture);',
    'for (const f of fans) {', 'if (Math.abs(f.x - eye.x) > reach || Math.abs(f.z - eye.z) > reach) continue;',
    `sphere.center.set(f.x, f.y + ${FAN_VIEW.centre}, f.z);`, 'const distance = sphere.center.distanceTo(eye);',
    // (a fan the cab has tumbled stays drawn while within reach, outside the view too: the headset's fans stand,
    // README gap list)
    'if (f.person?.fall && distance < reach) { f.distance = f.dist = distance; visible.push(f); continue; }',
    'if (distance > reach || !frustum.intersectsSphere(sphere) || occupied?.(f.x, f.z)) continue;',
    'visible.sort((a, b) => a.distance - b.distance);', 'if (visible.length > budget) visible.length = budget;',
    'f.m ??= member(f);',
    'if (!w.fall) { w.x = f.x; w.z = f.z; w.heading = f.heading; }', 'f.wx = w.x; f.wz = w.z; f.wh = w.heading;',
    'f.wy = floor(w.x, w.z, f.y) ?? f.y;',
    'f.pose = f.body ? { ground: true } : fanPose(f, f.m.d, time, viewer);',
    `const skinned = near.choose(visible.filter(f => f.distance < (light ? ${FAN_VIEW.light.skinned} : ${FAN_VIEW.full.skinned})));`,
    'for (const card of cards.values()) card.visible = false;',
    'const joints = f.joints = f.body ? jointsOf(f.body, m.d, { x, y: f.wy, z, heading }) : solvePose(m.d, f.pose);',
    'if (!isNear || near.coming(m)) figures.person([x, y, z], heading, joints, m.d, m.look);',
    'if (!f.sign) continue;', 'holdCard(cards.get(f.sign), f, joints);',
  ], 'fans-view.js createFans');
  inOrder(core, [
    'if (Math.abs(f.x - eye.x) > reach || Math.abs(f.z - eye.z) > reach) continue;',
    'const distance = Math.hypot(f.x - eye.x, f.y + FAN_VIEW.centre - eye.y, f.z - eye.z);',
    'if (distance > reach || occupied?.(f.x, f.z)) continue;',
    'visible.sort((a, b) => a.distance - b.distance || a.slot - b.slot);', 'if (visible.length > view.budget) visible.length = view.budget;',
    'f.pose = fanPose(f, f.d, time, viewer);', 'f.wx = f.x; f.wz = f.z; f.wh = f.heading;', 'const j = solvePose(f.d, f.pose);',
    'occupy(items) { occupied = Array.isArray(items) && items.length ? furnitureBlocksFans(items) : null; },',
    'tick(dt) { time += dt; ticks++; },',
  ], 'core/fans.mjs');
  // -- race/index.js: when the fans cheer, and the clock runs only then; the drive's race session asks the same
  inOrder(index, [
    `const ACTIVE = [${FAN_CHEER.phases.map((p) => `'${p}'`).join(', ')}];`,
    'const openingLine = opening?.route.at(opening.finish);',
    'reward: settled.rewardCents, how: e.how,', "openingFinish: Boolean(state.openingRun) && e.how === 'line',",
    `const atFinish = fieldResult?.openingFinish && openingLine && Math.hypot(viewer.x - openingLine.x, viewer.z - openingLine.z) < ${FAN_CHEER.finishM};`,
    'const cheering = Boolean(preview || atFinish || (course.opening && ACTIVE.includes(state.phase)));',
    'fans?.frame(dt, viewer, cheering, furniture);',
  ], 'race/index.js drawFans');
  inOrder(session, [
    'const openingLine = course.opening ? route.at(finish) : null;', 'paid = settled.rewardCents;', "openingFinish = Boolean(state.openingRun) && e.how === 'line';",
    'const atFinish = openingFinish && openingLine && Math.hypot(viewer.x - openingLine.x, viewer.z - openingLine.z) < FAN_CHEER.finishM;',
    'return Boolean(atFinish || (course.opening && FAN_CHEER.phases.includes(state.phase)));',
  ], 'race-session.mjs');
  inOrder(driveCore, ['const cheering = () => Boolean(stand && (race ?? leftRace)?.cheering(car));', 'return cheering() ? stand.packed(car) : noFans;',
    'if (cheering()) stand.tick(DT);'], 'drive-core.mjs');
  // -- figures.js: the shapes and their finish (the scene's fans.fcm), and person as the kit's FanFigure copies it
  inOrder(figures, [
    'const REF_H = 1.72;',
    `const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: ${FAN_FINISH.roughness}, metalness: ${FAN_FINISH.metalness} });`,
    `const hairMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: ${FAN_FINISH.hairRoughness}, metalness: ${FAN_FINISH.metalness} });`,
    'mesh.frustumCulled = false; mesh.count = 0; mesh.castShadow = false; mesh.receiveShadow = false;',
  ], 'figures.js');
  for (const part of FAN_PARTS) assert.ok(figures.includes(`${part}:`) || figures.includes(`'${part}'`) || figures.includes(`${part} `), `figures.js still has the shape ${part}`);
  // person and the pieces it puts, as they stood when FanFigure.pieces copied them (FanTests holds the copy to
  // the game's own person through the fixture; when this fails, read the change into Fans.swift and run export-reference.mjs)
  const { createHash } = await import('node:crypto');
  const pieces = ['  put(key, X, Y, Z, P, color) {', '  limb(A, B, r, color, key = \'limb\') {', '  framed(key, cx, cy, cz, s, P, color) {', '  person(root, heading, j, d, look) {', '  hand(E, W, k, color) {']
    .map((start) => squash(body(figures, start, '\n  }\n') + '\n  }')).join('\n') + squash(body(figures, '  ball(P, r, color, stretch = 1) {', '\n'));
  assert.equal(createHash('sha256').update(pieces).digest('hex').slice(0, 16), FANS_PERSON_HASH,
    'figures.js person, limb, framed, hand, ball or put changed: bring FanFigure.pieces (Fans.swift) to it, then set FANS_PERSON_HASH');
  inOrder(kit('Fans.swift'), [
    '/// The card\'s turn: three\'s Euler (0, yaw, roll) in the order YXZ (fans-view.js holdCard).',
    'simd_quatd(angle: cardYaw, axis: SIMD3(0, 1, 0)) * simd_quatd(angle: cardRoll, axis: SIMD3(0, 0, 1))',
    'public static let refH = 1.72',
    'let zx = xy * uz - xz * uy, zy = xz * ux - xx * uz, zz = xx * uy - xy * ux',
    'let zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx',
    'put(.ball, SIMD3(xx * a, xy * a, xz * a), SIMD3(yx * b, yy * b, yz * b), SIMD3(zx * c, zy * c, zz * c), at, colour)',
    '// (d.child is false: every fan is a grown-up, member\'s `kind: \'adult\'`)', 'let k = d.H / refH, g = d.girth * k',
    'framed(.torso, col(Rc, 0), col(Rc, 1), col(Rc, 2), SIMD3(g, d.torso, g), P, look.torso)',
    'limb(SIMD3(neck.x, neck.y - 0.03 * k, neck.z), head, 0.056 * g, look.skin)',
    'framed(.hair0, hx, hy, hz, SIMD3(r, r, r), head + 0.031 * k * hy + 0.023 * k * hz, look.hair)',
    'ball(S, 0.05 * g, look.sleeve)', 'hand(E, Wr, k, look.skin)',
    'let base = A - Y * d.ankleY * 0.95 + f * 0.06 * k',
    'framed(look.skates ? .skate : .shoe, X, Y, Z, SIMD3(k, k, k * (d.footLen / 0.258)), base, look.shoes)',
  ], 'Fans.swift');
  assert.ok(member(view, 'function member(f) {').includes("const m = { kind: 'adult', role, seed, d };"), 'every fan is a grown-up (FanFigure leaves out a child\'s girth)');
  // -- the app draws them so
  inOrder(app, [
    'entity.components.set(DynamicLightShadowComponent(castsShadow: false))',
    'let plane = MeshResource.generatePlane(width: Float(recipe.size[0]), height: Float(recipe.size[1]))',
    'back.baseColor = .init(tint: Self.colour(recipe.back))',
    'face.position = SIMD3(0, Float(recipe.lift), 0)',
    'behind.transform = Transform(scale: SIMD3(repeating: 1), rotation: simd_quatf(angle: .pi, axis: SIMD3(0, 1, 0)),',
    'g.setFillColor(colour(paper).cgColor)', 'g.setLineWidth(recipe.line)',
    'g.stroke(CGRect(x: recipe.border[0], y: recipe.border[1], width: recipe.border[2], height: recipe.border[3]))',
    'for (i, line) in text.components(separatedBy: "\\n").enumerated() {',
    'g.translateBy(x: recipe.centre, y: recipe.baseline + recipe.leading * Double(i))',
    'if wide > recipe.maxWidth { g.scaleBy(x: recipe.maxWidth / wide, y: 1) }',
    'words.draw(at: CGPoint(x: -wide / 2, y: -font.ascender))',
  ], 'RaceFans.swift');
  inOrder(drive, ['if let cheers { _ = core.cheer(fans: cheers, light: fansLight) }',
    'let loop = DriveLoop(core: core, slice: slice, eye: eye, plan: plan, kept: kept, ghost: ghost)',
    'raceFans?.update(out.fans, read: out.fansRead, bodies: nearPeople != nil ? out.fanBodies : [])'], 'DriveSession.swift');
  assert.ok(read('visionos/FogCityVision/Sources/AppModel.swift').includes('let fansFull = UserDefaults.standard.bool(forKey: "fansFull")'));
  assert.deepEqual(missed, [], 'lines of the game, the core or the app that have moved');
});

test('the promenade\'s dogs and pigeons are still placed, trotted, scattered and drawn as view.js has them', async () => {
  const { DOG_VIEW, PIGEON_VIEW } = await import('../core/animals.mjs');
  const { viewAnimalLines, flattenSource } = await import('../tools/game-animals.mjs');
  const view = read('waterfront/promenade/view.js'), mirror = read('visionos/core/animals.mjs'), core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (a line of the view that core/animals.mjs carries word for word)
  const mirrored = (lines, what) => { inOrder(view, lines, `view.js ${what}`); inOrder(mirror, lines, `core/animals.mjs ${what}`); };
  mirrored([
    'function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}',
    'const unit=(n,salt)=>hash(n^salt)/4294967296;',
  ], 'hash');
  // -- the dogs: made beside their walkers, each a stride; a frame puts each at its walker's right
  // hand on the crowd's surface, moves its trot on by the ground covered and eases it by the frame's time
  inOrder(view, ['const dogWalkers=state.people.filter(w=>w.dog);'], 'view.js dogs');
  mirrored(['const strides=dogWalkers.map(w=>({phase:(w.id*.37)%1,x:NaN,z:NaN,weight:0}));'], 'strides');
  // (only a dog within FAR_M of the camera either way is drawn, and only it moves its trot on)
  mirrored([
    'dogWalkers.forEach((w,k)=>{',
    'if(Math.abs(w.x-cx)>FAR_M||Math.abs(w.z-cz)>FAR_M)return;',
    'h=w.heading,fx=Math.sin(h),fz=-Math.cos(h),rx=-fz,rz=fx,x=w.x+rx*.57+fx*.62,z=w.z+rz*.57+fz*.62;',
    'const dy=surface(x,z,w.base??0);',
    'const gait=strides[k], distance=Math.hypot(x-gait.x,z-gait.z);', 'gait.x=x; gait.z=z;',
    'if(Number.isFinite(distance)&&distance<.5)gait.phase=(gait.phase+distance/dogStride)%1;',
    'const elapsed=Math.max(0,Math.min(.12,time-(gait.time??time)));', 'gait.time=time;',
    'gait.weight+=((w.v>.08?1:0)-gait.weight)*-Math.expm1(-elapsed*10);',
  ], 'dogs a frame');
  inOrder(view, ['o3.position.set(x,dy,z);o3.rotation.set(0,-h,0);o3.scale.setScalar(1);'], 'view.js dog placed');
  mirrored(['const sample=gait.phase*8, key=Math.floor(sample), mix=sample-key;', 'weights.fill(0);', 'weights[key]=gait.weight*(1-mix);', 'weights[(key+1)%8]=gait.weight*mix;'], 'the trot\'s keys');
  // (the dogs drawn are those near; the pigeons all or none)
  inOrder(view, ['dogs.count=n;', 'dogs.visible=n>0;', 'pigeons.visible=flock.some(p=>Math.hypot(p.x-cx,p.z-cz)<FAR_M);'], 'view.js which are drawn');
  inOrder(mirror, ['const FAR_M = DOG_VIEW.farM;', 'if (!at.drawn) return;', 'if (!flock.some(p=>Math.hypot(p.x-cx,p.z-cz)<PIGEON_VIEW.farM)) return;'], 'core/animals.mjs which are drawn');
  assert.ok(view.includes('export const LOD0_M=70,FAR_M=175;') && DOG_VIEW.farM === 175 && PIGEON_VIEW.farM === 175);
  // -- the pigeons: the flocks' birds at home; a frame pecks, steps off from anyone near (the list
  // round the camera within 60 m, then the cab within 3 m) and drifts home
  inOrder(view, ['for(const f of state.pigeons)for(let i=0;i<f.count;i++){'], 'view.js flocks');
  inOrder(mirror, ['for(const f of flocks)for(let i=0;i<f.count;i++){'], 'core/animals.mjs flocks');
  mirrored([
    'const a=unit(i*31+f.s|0,8)*Math.PI*2,r=.4+1.6*Math.sqrt(unit(i*31+f.s|0,9));',
    'flock.push({hx:f.x+Math.cos(a)*r,hz:f.z+Math.sin(a)*r,x:0,z:0,h:unit(i+f.s|0,10)*6.28,hop:0,peck:unit(i,11)*3,seed:i*977+f.s|0});',
    'for(const p of flock){p.x=p.hx;p.z=p.hz;}',
    'const pcells=list.filter(it=>it.d<60);', 'flock.forEach((p,i)=>{', 'let away=null;',
    'for(const it of pcells){const dx=p.x-it.w.x,dz=p.z-it.w.z;if(dx*dx+dz*dz<2.2){away={dx,dz};break;}}',
    'if(!away&&Math.hypot(p.x-car.x,p.z-car.z)<3)away={dx:p.x-car.x,dz:p.z-car.z};',
    'if(away&&p.hop<=0){const l=Math.hypot(away.dx,away.dz)||1;p.tx=p.x+away.dx/l*1.1;p.tz=p.z+away.dz/l*1.1;p.hop=.35;p.h=Math.atan2(away.dx,-away.dz);}',
    'if(p.hop>0){p.hop-=dt;const k=Math.min(1,dt/.35*1.4);p.x+=(p.tx-p.x)*k;p.z+=(p.tz-p.z)*k;}',
    'else if(Math.hypot(p.hx-p.x,p.hz-p.z)>.05){p.x+=(p.hx-p.x)*Math.min(1,dt*.15);p.z+=(p.hz-p.z)*Math.min(1,dt*.15);}',
    'const lift=p.hop>0?Math.sin(Math.max(0,p.hop)/.35*Math.PI)*.12:0;',
    'p.peck-=dt;if(p.peck<-.25)p.peck=.6+3*unit(p.seed+Math.floor(time),12);',
  ], 'pigeons');
  inOrder(view, ['o3.position.set(p.x,surface(p.x,p.z,0)+lift,p.z);o3.rotation.set(0,-p.h,0);', 'morph.morphTargetInfluences[0]=p.hop>0?0:p.peck<0?1:0;'], 'view.js pigeon placed');
  inOrder(mirror, ['poses[i].y = surface(p.x,p.z,0)+lift;', 'poses[i].peck = p.hop>0?0:p.peck<0?1:0;'], 'core/animals.mjs pigeon placed');
  // -- who the pigeons step off from: the view's list (render's consider, its guests from main.js),
  // which the core lists all round the cab; the view is drawn once a frame after the ticks, the cab's place for its camera
  inOrder(view, [
    'function render(car,dt,camera,otherPeople=[],player=null,rehearsing=false){', 'time+=dt;',
    'const reachOf=(o)=>o.w.robot?o.d*.4:o.d;',
    'for(const w of people)if(!w.onFare&&Math.abs(w.x-cx)<FAR_M&&Math.abs(w.z-cz)<FAR_M&&!robots?.has(w.id))consider(w);',
    'for(const w of otherPeople)if(w.visible!==false&&!robots?.has(w.id))consider(w);', 'if(robots)for(const r of robots.list())if(r.body.visible)consider(r.body);',
    'if(pas?.visible)consider(pas);',
    'list.sort((a,b)=>(a.w===pas?-1:b.w===pas?1:0)||(b.w.fall?.points?1:0)-(a.w.fall?.points?1:0)||reachOf(a)-reachOf(b)||a.w.id-b.w.id);',
  ], 'view.js list');
  inOrder(read('waterfront/promenade/index.js'), ['draw(car,dt,camera,otherPeople,rehearsing=false){view.render(car,dt,camera,otherPeople,walker,rehearsing);},'], 'promenade/index.js');
  inOrder(read('waterfront/main.js'), ["promenade?.draw(rendered.car,dt,camera,guests,readyPeople && mode==='intro' && cityReady);"], 'main.js frame');
  // (the headset has no robots, robot-uprising/ comes with the guns: reachOf is the distance; it looks among
  // those the crowd's step keeps about the cab, everyone within the crowd's sim radius and 14 m when it last
  // looked, which holds all within the pigeons' 60 m: crowd.mjs and race-quiet.mjs as they stand)
  inOrder(read('waterfront/promenade/crowd.mjs'), [
    'export const SIM_RADIUS=230;', 'const BUSY_RADIUS=182;',
    'if(!c||state.tick>=c.until||Math.abs(car.x-c.x)+Math.abs(car.z-c.z)>10||Math.abs(at.x-c.px)+Math.abs(at.z-c.pz)>10){',
    'const about=(w,p)=>{const r=(w.busy?BUSY_RADIUS:SIM_RADIUS)+14;return Math.abs(w.x-p.x)<r&&Math.abs(w.z-p.z)<r;};',
    'state.close={until:state.tick+15,x:car.x,z:car.z,px:at.x,pz:at.z,list:state.people.filter(w=>w.fall||about(w,car)||player&&about(w,player))};',
  ], 'crowd.mjs close list');
  inOrder(read('waterfront/promenade/race-quiet.mjs'), ['if(changed)state.close=null;'], 'race-quiet.mjs empties the close list');
  inOrder(core, [
    'for (const w of crowd.close?.list ?? crowd.people) if (!w.onFare && Math.abs(w.x - cx) < reach && Math.abs(w.z - cz) < reach) consider(w);',
    'for (const w of guests()) if (w.visible !== false) consider(w);', 'if (pas?.visible) consider(pas);',
    'list.sort((a, b) => (a.w === pas ? -1 : b.w === pas ? 1 : 0) || (b.w.fall?.points ? 1 : 0) - (a.w.fall?.points ? 1 : 0) || a.d - b.d || a.w.id - b.w.id);',
    'animals = crowd ? createAnimals(crowd) : null;', 'streetWalkers?.frame(car);', 'if (crowd && animals) animals.pose(car, shyOf, DT);',
  ], 'drive-core.mjs');
  assert.equal(PIGEON_VIEW.peopleM, 60);
  // -- the shapes: the view's flatten and the calls and finishes the exporter reads (it throws when one moves)
  assert.ok(flattenSource().startsWith('export function flatten(root,targetCount=1,opts={}){'));
  assert.ok(view.includes("import {flatten} from './flatten.mjs';"), 'view.js merges its animals with flatten.mjs');
  assert.deepEqual(viewAnimalLines(), { keys: 8, tintPrefix: 'dog_coat', dogRoughness: 0.85, pigeonRoughness: 0.7, strideM: 0.62, coatTints: 'ffffff' });
  assert.ok(view.includes("import walkingDogUrl from '../assets/walking-dog.glb?url';") && view.includes("loader.loadAsync(url('models/pigeon.glb'))"));
  // -- the bridge, the kit and the app: the rows read as the core writes them, the trot's weights
  // as the view gives them, placed as the view places them, a dog's shadow within the view's LOD0_M
  inOrder(read('visionos/core/bridge.mjs'), ['animalPoses: () => core.animalsPacked(),'], 'bridge.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  inOrder(kit('DriveCore.swift'), ['AnimalPoses.animals(packed: numbers("animalPoses"))'], 'DriveCore.swift');
  inOrder(kit('Animals.swift'), [
    'var m = simd_float4x4(simd_quatf(angle: Float(-heading), axis: SIMD3<Float>(0, 1, 0)))',
    'public static let width = 9',
    'let sample = phase * Double(keys), floored = floor(sample), mix = sample - floored',
    'weights[key] = weight * (1 - mix)', 'weights[(key + 1) % keys] = weight * mix',
    // (a dog written at its own weights: the standing corner plus each weighing key's offset, the standing normal)
    'let offset: SIMD3<Float> = p.keys[keys[j]][v] - standing', 'corner += offset * shares[j]',
    'out[at + v] = ParkVertex(position: corner, normal: p.normals[v])',
    'for (k, key) in p.keys.enumerated() where k < weights.count && weights[k] != 0 && weights[k].isFinite {',
    'for v in out.indices { out[v] += (key[v] - p.base[v]) * w }',
  ], 'Animals.swift');
  const { ANIMAL_ROW } = await import('../core/animals.mjs');
  assert.equal(ANIMAL_ROW.length, 9);
  inOrder(read('visionos/FogCityVision/Sources/AnimalFigures.swift'), ['static let shadowM = 70.0', 'finish.baseColor.tint = AnimalFigures.colour(hex)',
    'if blending, animal.kind == .dog {', 'if own.phase != animal.pose || own.weight != animal.weight { write(own, animal) }',
    'let weights = AnimalFrames.dogWeights(phase: animal.pose, weight: animal.weight, keys: dog.keyCount)',
    'count = shape.write(weights: weights, into: vertices)'], 'AnimalFigures.swift');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['people?.update(out.people, dt: running ? dt : 0)', 'animals?.update(out.animals, viewer: e)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core or the app that have moved');
});

test('the bay\'s boats and the float\'s catamaran are still posed as boats.js and ferries/index.js pose them', async () => {
  const { LANES } = await import('../../waterfront/bay-water/lanes.mjs');
  const { DOCKED_LANE, BOATS_VIEW, BOAT_ROW } = await import('../core/boats.mjs');
  const boats = read('waterfront/bay-water/boats.js'), ferries = read('waterfront/ferries/index.js'), mirror = read('visionos/core/boats.mjs');
  const core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the lanes' boats: core/boats.mjs carries boats.js update's pose lines word for word
  const posed = [
    'const next = { ferry: 0, ship: 0, sail: 0, motor: 0 };',
    'const st = boatState(lane, t, track);',
    'const kind = lane.kind, size = SIZE[kind], i = next[kind]++;',
    'const phase = i * 1.7 + lane.id.length;',
    "const heel = kind === 'sail' ? 0.2 * st.tack : 0;",
    "e.set(0.006 * Math.sin(t * 0.8 + phase) * (kind === 'ship' ? 0.3 : 1), -st.heading, heel + 0.01 * Math.sin(t * 0.63 + phase));",
    "const bob = kind === 'ship' ? 0 : 0.05 * Math.sin(t * 1.1 + phase);",
    "v.set(st.x, bob + (kind === 'ferry' ? 0.09 : 0), st.z);",
    "const grow = eye && (kind === 'sail' || kind === 'motor') ? Math.min(1.8, Math.max(1, Math.hypot(st.x - eye.x, st.z - eye.z, eye.y) / 1400)) : 1;",
    's.set(grow, grow, grow);',
  ];
  inOrder(boats, posed, 'boats.js update');
  inOrder(mirror, posed, 'core/boats.mjs');
  // (the view's turn is an 'YXZ' Euler composed with the place and the grow; every lane's boat in one
  // instance of its kind's mesh, in LANES order, never culled; the sails by tack, the other set to nothing)
  inOrder(boats, ['const lanes = LANES.map((lane) => ({ lane, track: lane.mode === \'pingpong\' ? laneTrack(lane) : null }));',
    'mesh.frustumCulled = false;', "e = new T.Euler(0, 0, 0, 'YXZ')", 'for (const { lane, track } of lanes) {', 'q.setFromEuler(e);', 'm.compose(v, q, s);', 'meshes[kind].setMatrixAt(i, m);',
    'meshes.sailsPort.setMatrixAt(i, st.tack > 0 ? m : ZERO);', 'meshes.sailsStarboard.setMatrixAt(i, st.tack > 0 ? ZERO : m);'], 'boats.js');
  inOrder(mirror, ['const lanes = LANES.map((lane) => ({ lane, track: lane.mode === \'pingpong\' ? laneTrack(lane) : null }));',
    "rows.push(BOAT_KINDS[kind], index, v.x, v.y, v.z, e.x, e.y, e.z, s.x, kind === 'sail' ? st.tack : 0, st.speed);"], 'core/boats.mjs');
  // (the bay's water poses them with the camera's place, on its own clock from the page's first frame)
  inOrder(read('waterfront/bay-water/index.js'), ['const states = boats ? boats.update(t, night, camera?.position) : [];'], 'bay-water/index.js');
  // -- the catamaran at the downtown float
  const docked = [
    'downtown.position.set(182,.09,29); downtown.rotation.y=-.92;',
    'downtown.visible=Math.hypot(car.x-182,car.z-29)<1750;',
    'downtown.position.y=.10+.055*Math.sin(seconds*1.03);',
    'downtown.rotation.z=.005*Math.sin(seconds*.86);',
  ];
  inOrder(ferries, docked, 'ferries/index.js');
  inOrder(mirror, docked, 'core/boats.mjs');
  // (the second catamaran, off Mission Bay, shown within 1,750 m of the viewer: the course comes no nearer than 1.8 km)
  inOrder(ferries, ['const channel=new T.CatmullRomCurve3([[580,1926],', 'cove.visible=Math.hypot(car.x-point.x,car.z-point.z)<1750;'], 'ferries/index.js cove');
  assert.equal(BOATS_VIEW.dockedM, 1750);
  inOrder(read('waterfront/main.js'), ['seconds += dt;', 'ferries.update(sceneryViewer, seconds);'], 'main.js');
  // -- the core: posed once a call, before the tick, on a clock no new drive sets back
  inOrder(core, ['const boats = harness ? null : createBoats();', 'let scenic = 0;',
    'boats?.pose(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, car);', 'place(startPose(), 0, true);', 'poseBoats();',
    'function advance(raw, driver, auto = false) {', 'scenic++;', 'poseBoats();'], 'drive-core.mjs');
  assert.equal(DOCKED_LANE, LANES.length);
  assert.equal(BOAT_ROW.length, 11);
  // -- the bridge, the kit and the app
  inOrder(read('visionos/core/bridge.mjs'), ['boatPoses: () => core.boatsPacked(),'], 'bridge.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  inOrder(kit('DriveCore.swift'), ['BoatPoses.boats(packed: numbers("boatPoses"))'], 'DriveCore.swift');
  inOrder(kit('Boats.swift'), [
    'simd_quatd(angle: euler.y, axis: [0, 1, 0]) * simd_quatd(angle: euler.x, axis: [1, 0, 0]) * simd_quatd(angle: euler.z, axis: [0, 0, 1])',
    'public static let width = 11',
  ], 'Boats.swift');
  inOrder(read('visionos/FogCityVision/Sources/BayBoats.swift'), ['shown.hull.transform = Transform(matrix: boat.matrix())',
    'shown.port?.isEnabled = boat.tack > 0', 'shown.starboard?.isEnabled = boat.tack <= 0'], 'BayBoats.swift');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['animals?.update(out.animals, viewer: e)', 'boats?.update(out.boats)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core or the app that have moved');
});

test('the air taxis are still picked and drawn as air-taxis/index.js and model.js pick and draw them', async () => {
  const { AIR_TAXI_ROW, AIR_TAXIS_VIEW } = await import('../core/air-taxis.mjs');
  const view = read('waterfront/air-taxis/index.js'), model = read('waterfront/air-taxis/model.js'), mirror = read('visionos/core/air-taxis.mjs');
  const core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- index.js's frame: every loop's aircraft flown by the game's own routes, those within reach handed to the fleet
  const picked = [
    'for (let i=0; i<lane.count; i++) {',
    'flightPose(pose,lane,seconds,i);',
    'const d=pose.position.distanceToSquared(camera.position);',
    'if (d<(low ? 1500**2 : 2300**2))',
  ];
  inOrder(view, ['import { lanes, flightPose } from \'./routes.js\';', 'const pose=new T.Object3D();', 'for (const lane of lanes) {', ...picked, 'fleet.draw(pose,d,i);'], 'air-taxis/index.js');
  inOrder(mirror, ['import { lanes, flightPose } from \'../../waterfront/air-taxis/routes.js\';', 'lanes.forEach((lane, at) => {', ...picked, 'draw(pose,d,i,at);'], 'core/air-taxis.mjs');
  // -- model.js's fleet: the full fleet's far and near bodies by livery, the lamps within 740 m, the discs when close, turned by the clock
  inOrder(model, [
    'const bodies=detail=>[0x167c82,0xe26730].map(accent=>batch(shell(accent,detail),paint));',
    'const far=bodies(false),near=low ? far : bodies(true);',
    'const lights=batch(lamps(),new T.MeshBasicMaterial({vertexColors:true,toneMapped:false}));',
    'const props=low ? null : batch(...propellers());',
    'if(props)props.material.map.rotation=seconds*6.8;',
    'const close=d2<440**2;',
    'const body=(close ? near : far)[id%2];',
    'pose.updateMatrix();',
    'if(d2<740**2)lights.setMatrixAt(lights.count++,pose.matrix);',
    'if(close && props)props.setMatrixAt(props.count++,pose.matrix);',
  ], 'air-taxis/model.js');
  inOrder(model, ['map.center.set(.5,.5);', 'pos.push(x*sign+(u-.5)*2.21,y+(v-.5)*2.21,z-.07);uv.push(u,v);', 'mesh.frustumCulled=false;'], 'model.js discs');
  inOrder(mirror, ['const low = AIR_TAXIS_VIEW.low, props = !low;', 'const close=d2<440**2;', 'const lit = d2<740**2;',
    'close ? 1 : 0, id%2, lit ? 1 : 0, close && props ? spin : 0);', 'spin = seconds*6.8;'], 'core/air-taxis.mjs');
  assert.equal(AIR_TAXIS_VIEW.low, false);
  assert.equal(AIR_TAXI_ROW.length, 12);
  // -- main.js: made with the scene, flown every frame on the page's `seconds` with the camera
  inOrder(read('waterfront/main.js'), ['const airTaxis = createAirTaxis(scene, low);', 'seconds += dt;', 'airTaxis(seconds,camera);'], 'main.js');
  // -- the core: posed once a call, before the tick, with the boats, on the clock no new drive sets back
  inOrder(core, ['const airTaxis = harness ? null : createAirTaxis();', 'let scenic = 0;',
    'airTaxis?.pose(scenic * DT, { position: { x: car.x, y: car.y + BOATS_EYE_M, z: car.z } });'], 'drive-core.mjs');
  // -- the bridge, the kit and the app
  inOrder(read('visionos/core/bridge.mjs'), ['airTaxiPoses: () => core.airTaxisPacked(),'], 'bridge.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  inOrder(kit('DriveCore.swift'), ['AirTaxiPoses.taxis(packed: numbers("airTaxiPoses"))'], 'DriveCore.swift');
  inOrder(kit('AirTaxis.swift'), [
    'simd_quatd(angle: euler.y, axis: [0, 1, 0]) * simd_quatd(angle: euler.x, axis: [1, 0, 0]) * simd_quatd(angle: euler.z, axis: [0, 0, 1])',
    'simd_quatf(angle: Float(spin.truncatingRemainder(dividingBy: 2 * Double.pi)), axis: [0, 0, 1])',
    'public static let width = 12',
  ], 'AirTaxis.swift');
  inOrder(read('visionos/FogCityVision/Sources/AirTaxiFleet.swift'), ['shown.aircraft.transform = Transform(matrix: taxi.matrix())',
    'if shown.near == nil { shown.near = clone(livery[1], into: shown.aircraft) }', 'let turn = AirTaxiInSight.disc(spin: taxi.spin)',
    'shown.far = clone(livery[0], into: shown.aircraft)', 'shown.lamps?.isEnabled = taxi.lit'], 'AirTaxiFleet.swift');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['boats?.update(out.boats)', 'airTaxis?.update(out.airTaxis)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core or the app that have moved');
});

test('the public art is still met and shown as public-art/index.js and loop-gallery.js have it', async () => {
  const { LOOP_REACH, ART_REACH_M, ART_LEVELS } = await import('../core/public-art.mjs');
  const { PUBLIC_ART_MAIN_LINES } = await import('../tools/game-public-art.mjs');
  const index = read('waterfront/public-art/index.js'), gallery = read('waterfront/public-art/loop-gallery.js'), mirror = read('visionos/core/public-art.mjs');
  const core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- index.js: the full art's radii, the sculptures' solid circles, what it gives the cab, and its update
  inOrder(index, [
    "import { lineDistance, lodLevel, solidCircles, toWorld, SOLIDS } from './geometry.mjs';",
    "const radii = quality === 'low' ? BUDGET.low : BUDGET.high;",
    "items.push({ item, root, near, far, anchor: { ...anchor, y }, kind, lod: 'near', nearTris, farTris, solids: solidCircles(kind, anchor) });",
    'const solids = items.flatMap((it) => (it.solids ?? []).map((c) => Object.freeze({ ...c, art: it.item.id })));',
    'loop?.update(viewer,seconds);',
    'const d = lineDistance(RIBBON_LINE, viewer.x, viewer.z);',
    "setLod(it, it.lod !== 'off' ? (d <= radii.ribbonLeave ? 'near' : 'off') : (d <= radii.ribbon ? 'near' : 'off'));",
    'setLod(it, lodLevel(Math.hypot(viewer.x - it.anchor.x, viewer.z - it.anchor.z), it.lod, radii));',
    'nearby(p, reach = 12) {',
    'const out = loop?.nearby(p, reach) ?? [];',
    'for (const c of solids) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push({ x: c.x, z: c.z, r: c.r, person: false, art: c.art });',
  ], 'public-art/index.js');
  // -- loop-gallery.js: a work's reach and holds, and its contacts
  const reaches = [
    'const near = low ? 52 : 100,',
    'far = low ? 210 : 400;',
    "const nearThreshold = near + (item.level === 'near' ? 12 : 0),",
    "farThreshold = far + (item.level !== 'off' ? 24 : 0);",
    "const level = d2 > farThreshold ** 2 ? 'off' : d2 <= nearThreshold ** 2 ? 'near' : 'far';",
    'if (Math.hypot(p.x - item.work.x, p.z - item.work.z) > reach + 24) continue;',
    'item.contacts ??= contactCircles(item);',
    'for (const c of item.contacts) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push(c);',
  ];
  inOrder(gallery, ["const EXISTING = new Set(['got-framed', 'coralee']);", ...reaches], 'loop-gallery.js');
  assert.deepEqual(LOOP_REACH, { near: 100, nearHold: 12, far: 400, farHold: 24, look: 24 });
  assert.equal(ART_REACH_M, 12);
  assert.deepEqual(ART_LEVELS, ['off', 'far', 'near']);
  inOrder(mirror, [
    "import { lineDistance, lodLevel } from '../../waterfront/public-art/geometry.mjs';",
    "import { RIBBON_LINE } from '../../waterfront/public-art/ribbon-trace.mjs';",
    'if (Math.hypot(p.x - item.work.x, p.z - item.work.z) > reach + LOOP_REACH.look) continue;',
    'for (const c of item.contacts) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push(c);',
    'for (const c of solids) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push({ x: c.x, z: c.z, r: c.r, person: false, art: c.art });',
    "const nearThreshold = LOOP_REACH.near + (item.level === 'near' ? LOOP_REACH.nearHold : 0),",
    "farThreshold = LOOP_REACH.far + (item.level !== 'off' ? LOOP_REACH.farHold : 0);",
    "item.level = d2 > farThreshold ** 2 ? 'off' : d2 <= nearThreshold ** 2 ? 'near' : 'far';",
    'const d = lineDistance(RIBBON_LINE, viewer.x, viewer.z);',
    "ribbon.lod = ribbon.lod !== 'off' ? (d <= radii.ribbonLeave ? 'near' : 'off') : (d <= radii.ribbon ? 'near' : 'off');",
    'for (const it of sculptures) it.lod = lodLevel(Math.hypot(viewer.x - it.anchor.x, viewer.z - it.anchor.z), it.lod, radii);',
  ], 'core/public-art.mjs');
  // -- main.js: made with its ground, asked for what the cab meets after the roadside and before the parked cars, updated each frame from the camera
  inOrder(read('waterfront/main.js'), PUBLIC_ART_MAIN_LINES.slice(0, 7), 'main.js (made)');
  inOrder(read('waterfront/main.js'), PUBLIC_ART_MAIN_LINES.slice(7), 'main.js (asked)');
  // -- the core: in the cab's way and the race's cars' after the roadside, before the parked cars; picked with the boats
  inOrder(core, [
    "const art = harness ? null : context?.publicArt !== undefined ? context.publicArt : context?.roads ? null : slice.publicArt ? createSliceArt(slice.publicArt) : null;",
    'art?.update({ x: car.x, z: car.z });',
    'const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []), ...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point), ...(south ? south.standing(point) : []), ...ferryStallContacts(tents, point, stalls ? knocks : null), ...(art ? art.nearby(point) : []), ...(fleet ? fleet.nearby(point) : []),',
    'let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []), ...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car), ...beach].filter((c) => !c.knock);',
    'if (art) obstacles.push(...art.nearby(car));',
    'if (fleet) obstacles.push(...fleet.nearby(car));',
  ], 'drive-core.mjs');
  // -- the bridge, the kit and the app
  inOrder(read('visionos/core/bridge.mjs'), ['publicArtLevels: () => core.publicArtPacked(),'], 'bridge.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  inOrder(kit('DriveCore.swift'), ['ArtLevel.levels(packed: numbers("publicArtLevels"))'], 'DriveCore.swift');
  inOrder(kit('PublicArt.swift'), ['case 2: return .near', 'case 1: return .far', 'default: return .off', 'let q = simd_quatd(angle: yaw, axis: [0, 1, 0])'], 'PublicArt.swift');
  inOrder(kit('DriveLoop.swift'), ['publicArt = core.publicArtLevels()', 'if steps > 0 { publicArt = core.publicArtLevels() }'], 'DriveLoop.swift');
  inOrder(read('visionos/FogCityVision/Sources/PublicArtPieces.swift'), ['piece.group.transform = Transform(matrix: item.matrix())',
    'for entity in piece.near { entity.isEnabled = level == .near }', 'for entity in piece.far { entity.isEnabled = level == .far }'], 'PublicArtPieces.swift');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['airTaxis?.update(out.airTaxis)', 'publicArt?.update(out.publicArt)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core or the app that have moved');
});

test('the south waterfront\'s circles are still met, and the market\'s stalls met and taken apart, as south-waterfront/index.js and ferry-stalls.js have them', () => {
  const index = read('waterfront/south-waterfront/index.js'), stalls = read('waterfront/promenade/ferry-stalls.js'), mirror = read('visionos/core/south-contacts.mjs');
  const core = read('visionos/core/drive-core.mjs'), main = read('waterfront/main.js');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- index.js: the circles binned by its own key, a lamp post its own breakable, the cells round the car, the impact and the reset
  inOrder(index, [
    'const cell = BUDGET.colliderCell, bins = new Map();',
    'const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;',
    'const lampFalls=createFallingLamps(plan.lamps,[lampPole,lampGlass]);',
    'const breakables=createBreakableProps(lampFalls);',
    'const lampIds=new Map(plan.lamps.map((lamp,index)=>[lamp.id,index]));',
    'for (const c of plan.colliders) {',
    'const k = key(Math.floor(c.x / cell), Math.floor(c.z / cell));',
    'const shape={x:c.x,z:c.z,r:c.r,person:false};',
    'bins.get(k).push(index===undefined ? shape :',
    "{...PROP_SPECS.lamp,...shape,kind:'lamp',id:'south:'+c.id,index});",
    'impact(dt,contacts){breakables.update(contacts);lampFalls.update(dt);},',
    'resetLamps(){breakables.reset();},',
    'nearby(car) {',
    'breakables.begin();',
    'const cx = Math.floor(x / cell), cz = Math.floor(z / cell), out = [];',
    'for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const list = bins.get(key(cx + dx, cz + dz)); if(list)for(const shape of list){',
    "const hit=shape.kind==='lamp' ? breakables.obstacle(shape,car) : shape;",
  ], 'south-waterfront/index.js');
  inOrder(read('waterfront/falling-lamps.js'), ['topple({ index }, dx, dz) {', 'const foot = lamps[index];', 'if (!foot || !Math.hypot(dx, dz)) return false;'], 'falling-lamps.js');
  // -- ferry-stalls.js: the stalls' parts for the knocks, and the table fronts the car meets until it strikes them
  inOrder(stalls, [
    'const tableZ=-.85;',
    'export function stallParts(index) {',
    "const parts=[{name:'canopy',kind:'stall-canopy',x:0,y:-.055,z:0},{name:'table',kind:'stall-table',x:0,y:0,z:tableZ}];",
    "for(let bin=0;bin<5;bin++)parts.push({name:'tray-'+bin,kind:'stall-tray',x:(bin-2)*.492,y:.79,z:tableZ,on:'table'});",
    'export function marketGeometry(tents,surface,runs=null) {',
    "const stallKey=(tent,name)=>'stall:'+tent+':'+name;",
    'return {x:t.x+x*c-z*s,y:base+y,z:t.z+x*s+z*c,yaw:-t.heading};',
    'export function stallSource(tents,surface) {',
    'const base=surface(t.x,t.z,0);',
    "...(part.name==='table'?{parts:parts.filter(p=>p.on==='table').map(item)}:{}),",
    'export function ferryStalls(tents,surface,knocks=null) {',
    'knocks.add(stallSource(tents,surface));',
    'pieces.add(key,[loose],place(t,part,0));',
    'export function ferryStallContacts(tents,point,knocks=null) {',
    'if(Math.abs(t.x-point.x)>10||Math.abs(t.z-point.z)>10)return;',
    "const knock=stallKey(i,'table');", 'if(knocks?.knocked(knock))return;',
    'const c=Math.cos(t.heading),s=Math.sin(t.heading);',
    'for(const x of [-.88,-.44,0,.44,.88]){',
    'hits.push({x:t.x+x*c-tableZ*s,z:t.z+x*s+tableZ*c,r:.39,...(knocks?{knock}:{})});',
  ], 'ferry-stalls.js');
  // (the promenade's view adds the stalls to the knocks main.js gives the crowd, standing on the crowd's own surface; main.js
  // leaves the marked table fronts to the knocks, `knocks.filter(...)`, as the core does)
  inOrder(read('waterfront/promenade/view.js'), ['const surface=state.surface;', 'const market=ferryStalls(tents,surface,knocks),stall=market.mesh;'], 'promenade/view.js');
  inOrder(main, ['const crowdParts = {', 'knocks,', 'const promenadeLoad = createPromenade(scene, { ...crowdParts, state: people })'], 'main.js (the crowd\'s knocks)');
  assert.ok(main.includes('knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person),'), 'main.js: the knockables left out of the car\'s obstacles');
  assert.equal(/STALLS|stallContacts/.test(mirror), false, 'the headset\'s own copy of the table fronts is gone: the core asks the game\'s');
  inOrder(mirror, [
    'const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;',
    'if (!foot || !Math.hypot(dx, dz)) return false;',
    "bins.get(k).push(lamp < 0 ? shape : { ...PROP_SPECS.lamp, ...shape, kind: 'lamp', id: 'south:' + lamps[lamp].id, index: lamp });",
    'for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {',
    "const hit = shape.kind === 'lamp' ? each(shape) : shape;",
    'breakables.begin();',
    'impact(contacts) { breakables.update(contacts); },',
  ], 'core/south-contacts.mjs');
  // -- main.js: asked for after the roadside, the south waterfront then the market's tables; struck after the roadside's update; stood again on a restart
  inOrder(main, [
    '...street.nearby(point), ...presidio.nearby(point), ...(arguello?.nearby(point) ?? []), ...southWaterfront.nearby(point), ...ferryStallContacts(promenade?.state.tents, point, knocks), ...rincon.nearby(point),',
    // (the art is two parts now, as built: the loop gallery at the start, then Herb Caen Way's pieces; the core's one list keeps that order)
    '...publicArt.nearby(point), ...(herbCaenArt?.nearby(point) ?? []), ...parked.nearby(point),',
  ], 'main.js (asked)');
  inOrder(main, ['street.update(DT, contacts);', 'southWaterfront.impact(DT,contacts);'], 'main.js (struck)');
  inOrder(main, ['street.reset();', 'southWaterfront.resetLamps();'], 'main.js (restart)');
  // -- the core
  inOrder(core, [
    'let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []), ...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car), ...beach].filter((c) => !c.knock);',
    'if (south) obstacles.push(...south.nearby(car));',
    'if (!harness) obstacles.push(...knocks.filter(ferryStallContacts(tents, car, stalls ? knocks : null)));',
    'if (art) obstacles.push(...art.nearby(car));',
    'breakables.update(contacts);',
    'stepCones();',
    'south?.impact(contacts);',
  ], 'drive-core.mjs');
  inOrder(core, ['breakables.reset();', 'south?.reset();'], 'drive-core.mjs (reset)');
  // (the stalls the next source of the core's knocks after the roadside's cones and before Jefferson's stands, on the people's tents
  // and the crowd's surface; each part flung and told as the others)
  inOrder(core, [
    "import { stallSource, ferryStallContacts } from '../../waterfront/promenade/ferry-stalls.js';",
    'if (cones.length) knocks.add({',
    'if (!harness) knocks.add({ near: (point, reach) => (stalls ? stalls.near(point, reach) : []) });',
    'function standMarket(surfaceAt) {',
    'stalls = !harness && tents.length && surfaceAt ? stallSource(tents, surfaceAt) : null;',
    'for (const it of [item, ...(item.parts ?? [])]) byKey.set(it.key, it);',
    'standMarket(context?.people?.surface);',
    'standMarket(people?.surface);',
    '...(kit ? kit.items : []), ...sets, ...stallItems, ...(jefferson ? jefferson.stands : [])]) {',
  ], 'drive-core.mjs (the stalls)');
  assert.ok(core.indexOf('if (!harness) knocks.add({ near: (point, reach) => (stalls') < core.indexOf('jefferson?.loosen(knocks);'), 'the stalls before the stands');
  assert.ok(read('visionos/tools/build-core.mjs').includes("'waterfront/promenade/ferry-stalls.js',"), 'ferry-stalls.js keeps three in the bundle');
  // -- the scenery capture: the public art left to its own export, the south waterfront's posts liftable
  const tool = read('visionos/tools/capture-scenery.mjs');
  inOrder(tool, ["'south-waterfront/south-waterfront-lamp-poles': 'south', 'south-waterfront/south-waterfront-lamp-lanterns': 'south',"], 'capture-scenery.mjs');
  assert.ok(/EXCLUDE_TOP = \/\^\([^)]*\|public-art\|/.test(tool), 'the capture leaves the public art out');
  inOrder(index, ["group.name = 'south-waterfront';", "lampPole.name = 'south-waterfront-lamp-poles'; lampGlass.name = 'south-waterfront-lamp-lanterns';"], 'south-waterfront/index.js (names)');
  inOrder(read('waterfront/public-art/index.js'), ["group.name = 'public-art';"], 'public-art/index.js (name)');
  // (the market's one mesh, its stall parts held apart by the game's own runs of marketGeometry, each under its knock key, at the
  // drive core's place for it)
  inOrder(read('waterfront/promenade/view.js'), ["const group=new T.Group();group.name='promenade';"], 'promenade/view.js (name)');
  inOrder(stalls, ["if(name)runs.push({key:stallKey(tent,name),start:at,count:0});", "mesh.name='promenade:market';"], 'ferry-stalls.js (runs, name)');
  inOrder(tool, [
    "import { marketGeometry } from '../../waterfront/promenade/ferry-stalls.js';",
    "export const MARKET_MESH = 'promenade/promenade:market';",
    'const local = marketGeometry(tents.map(() => ({ x: 0, z: 0, heading: 0 })), () => 0, runs).attributes.position;',
    "parts.set(run.key, { F: { id: run.key, foot: [it.x, it.y, it.z], furnishing: 'market', kind: it.kind, yaw: it.yaw, drawn: true, slot: 0, triangles: 0 }, run });",
    "for (const F of holdMarketParts(objects, geo, market)) furnished.set('market|' + F.id, F);",
    "market: of('market').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw), triangles: F.triangles })),",
    'const market = createDriveCore(slice);',
  ], 'capture-scenery.mjs (the market)');
  assert.deepEqual(missed, [], 'lines of the game, the core or the capture that have moved');
});

test('the fare\'s rider still looks about as seat-pose.mjs and occupants/index.js have it, and the app counts the seconds as they do', async () => {
  const { RIDER_LOOK_LINES } = await import('../tools/game-occupants.mjs');
  const pose = read('waterfront/occupants/seat-pose.mjs'), occupants = read('waterfront/occupants/index.js');
  const rider = read('visionos/FogCityVision/Sources/CabRider.swift'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SkinFile.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the game: the look's seconds advance before the turn, the rider's look about the head's parent, back into its frame
  inOrder(pose, ['export function pose(rig,steer,dt){', 'for(const [n,q] of rig.rest)b[n].quaternion.copy(q);', 'rig.time+=Math.max(0,dt||0);', '}else{', ...RIDER_LOOK_LINES], 'seat-pose.mjs (pose)');
  inOrder(pose, ['function yawBone(bone,yaw){', 'if(!yaw)return;', '_q.setFromAxisAngle(_d.set(0,1,0),yaw);', 'bone.getWorldQuaternion(_q2).premultiply(_q);',
    'bone.parent.getWorldQuaternion(_q).invert();', 'bone.quaternion.copy(_q.multiply(_q2));'], 'seat-pose.mjs (yawBone)');
  inOrder(pose, ["const moving=['Head',"], 'seat-pose.mjs (the head is one of the bones pose() moves)');
  // -- a body newly shown starts from 0 s, then each frame poses it with that frame's seconds
  inOrder(occupants, ['if(shown!==body&&!claimed)body.rig.time=0;', 'body.root.visible=true;if(!claimed)pose(body.rig,0,dt);'], 'occupants/index.js (update)');
  inOrder(occupants, ['c.rig.time=0;pose(c.rig,0,0);'], 'occupants/index.js (releaseRider)');
  // -- the app: as the game counts them
  inOrder(rider, ['if seatWants != seat { seat = seatWants; seated = 0 }', 'guard lookAbout, let head = skins[shown], let look = scene.look else { return }', 'seated += max(0, dt)',
    'let q = SkinFile.turn(head.look, angle: look.angle(at: seated))'], 'CabRider.swift');
  inOrder(kit, ['return simd_quatd(angle: angle, axis: simd_normalize(SIMD3(look.axis[0], look.axis[1], look.axis[2]))) * rest'], 'SkinFile.swift (turn)');
  assert.deepEqual(missed, [], 'lines of the game or the app that have moved');
});

test('the nearest people are still chosen, played, lifted and turned as view.js, CrowdHumans, PlayerBodies, HumanFeet and glances.mjs have them', async () => {
  const { NEAR_VIEW, NEAR_HORN_S } = await import('../core/near-bodies.mjs');
  const { FEET } = await import('../tools/near-pose.mjs');
  const view = read('waterfront/promenade/view.js'), crowd = read('src/render/crowd-humans.ts'), player = read('src/render/player-body.ts');
  const feet = read('src/render/human-feet.ts'), glances = read('waterfront/promenade/glances.mjs'), mirror = read('visionos/core/near-bodies.mjs');
  const three = (p) => read('node_modules/three/src/' + p);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const short = (n) => String(n).replace(/^0\./, '.');
  // -- view.js: who gets a body, how it is played, and the head's glance
  inOrder(view, [`export const NEAR_CAP=${NEAR_VIEW.cap};`, `export const NEAR_M=${NEAR_VIEW.nearM},NEAR_KEEP_M=${NEAR_VIEW.keepM};`,
    `const BUSY_CAP=${NEAR_VIEW.busy.cap},BUSY_M=${NEAR_VIEW.busy.nearM},BUSY_KEEP_M=${NEAR_VIEW.busy.keepM};`,
    `const PASS_FROM=${NEAR_VIEW.passFrom},PASS_CAP=${NEAR_VIEW.passCap},PASS_REACH=${short(NEAR_VIEW.passReach)};`,
    'const busy=!low&&state.people.some(w=>w.busy),nearCap=low?7:busy?BUSY_CAP:NEAR_CAP,nearM=low?43:busy?BUSY_M:NEAR_M,nearKeep=low?49:busy?BUSY_KEEP_M:NEAR_KEEP_M;',
    'new CrowdHumans(bytes,!low,RIDER_FILES,{activities:true,stream:true})',
    'humans.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));',
    // (the joggers' runner bodies: the core runs the game's own createRunnerBodies, made as the view makes it)
    'const runners=createRunnerBodies(bytes,!low,state.people);', 'runners.setSupportHeight((x,_y,z)=>absoluteFloor??surface(x,z,base));'], 'view.js (the near tier)');
  inOrder(read('waterfront/promenade/runners/index.js'), ['export function createRunnerBodies(bytes,shadows,people=[]){',
    'const humans=new CrowdHumans(load,shadows,URLS,{stream:true,characterIndex:id=>local.get(id)??characterFor(id,firstLocal)});', 'humans.drawSpeed=(w,speed)=>{'], 'runners/index.js (the runner bodies)');
  inOrder(mirror, ['const runners = createRunnerBodies(() => Promise.reject(new Error(\'the runner bodies have no files here\')), false, people);', 'runners.setSupportHeight(() => floor);',
    'runners.begin(dt, nearCap);', 'if (w.jog) {', 'if (runners.add(w.id, x, y, z, w.heading, runners.drawSpeed(w, speed), step, pose)) {', 'runners.end();'], 'core/near-bodies.mjs (the runner bodies)');
  inOrder(view, ['let time=0,hornAt=-Infinity,reach=1;', 'const passing=busy&&!player&&Math.abs(car.speed??0)>PASS_FROM;',
    'reach+=Math.max(-dt,Math.min(dt,(passing?PASS_REACH:1)-reach));', 'const zoom=portraitScale(camera)*reach,bodyCap=passing?PASS_CAP:nearCap;',
    'if(time-lastLookSweep>8){', 'for(const id of looks.keys())if(id>=state.people.length&&!transient.has(id))looks.delete(id);',
    'humans.begin(dt,nearCap);runners.begin(dt,nearCap);', 'leapDrawOffset(w.dodge,0,offset);', 'const x=w.x+offset.x,z=w.z+offset.z;',
    'const speed=w.dodge?Math.hypot(w.dodge.vx,w.dodge.vz):w.groundSpeed??w.v??0;', "const pose=w.dodge?.phase==='dive'&&!w.dodge.leap?null:w.dodge;",
    'const wasNear=seen.has(w.id);', `if((nearNow.size<bodyCap||wasNear&&nearNow.size<nearCap)&&(w.fall?.points&&d<nearKeep+${NEAR_VIEW.fallM}||d<nearM*zoom||wasNear&&d<nearKeep*zoom||w===pas&&d<nearKeep+${NEAR_VIEW.fareM})){`,
    'base=w.base??0;absoluteFloor=w.y;', `let step=wasNear?dt:dt+lookOf(w).phase*${short(NEAR_VIEW.phaseStep)};if(w.robot)step=robots.pace(w.robot,step);`,
    'item.activity=activityFor(w,state.tick,speed,lookOf(w));', 'if(state.lively&&w===pas)item.activity=eagerHail(item.activity);',
    'if(isNear=w.jog?runners.add(rigId,x,y,z,w.heading,runners.drawSpeed(w,speed),step,pose):humans.add(rigId,x,y,z,w.heading,w.robot?.away?-speed:speed,step,pose,item.activity)){',
    'nearNow.add(w.id);', 'if(!w.jog&&w!==pas){', 'if(!w.robot)glances.apply(root,glanceYaw(w,-root.rotation.y,car,time-hornAt,y,player),dt,wasNear);',
    'humans.end();runners.end();'], 'view.js (render)');
  // (the core: the same tiers, the eye no zoom lens; robots, which the headset has not, aside)
  inOrder(mirror, ['const tier = busy ? NEAR_VIEW.busy : NEAR_VIEW, nearCap = tier.cap, nearM = tier.nearM, nearKeep = tier.keepM;',
    'const passing = busy && Math.abs(car.speed ?? 0) > NEAR_VIEW.passFrom;', 'reach += Math.max(-dt, Math.min(dt, (passing ? NEAR_VIEW.passReach : 1) - reach));',
    'const zoom = reach, bodyCap = passing ? NEAR_VIEW.passCap : nearCap;', 'humans.begin(dt, nearCap);',
    'if ((nearNow.size < bodyCap || wasNear && nearNow.size < nearCap) && (w.fall?.points && d < nearKeep + NEAR_VIEW.fallM || d < nearM * zoom || wasNear && d < nearKeep * zoom || w === pas && d < nearKeep + NEAR_VIEW.fareM)) {'],
    'core/near-bodies.mjs (the tiers)');
  inOrder(read('visionos/core/drive-core.mjs'), ['const busy = crowd.people.some((w) => w.busy);', 'const list = peopleInSight(nearReach(busy)).map(({ w, d, index, rider }) => ({',
    'nearBodies.step(list, DT, crowd.tick, car, crowd.passenger ?? null, Boolean(crowd.lively), keep, busy);'], 'drive-core.mjs (the near tier)');
  assert.ok(read('waterfront/promenade/silhouettes.mjs').includes('return camera?.isPerspectiveCamera ? Math.max(1, camera.projectionMatrix.elements[5] * chaseTan) : 1;'), 'portraitScale: 1 at the chase view and wider');
  inOrder(view, [`horn(){if(time-hornAt>${NEAR_HORN_S})hornAt=time;}`], 'view.js (horn)');
  // (the mirror's activityFor is view.js's, letter for letter but for spaces and comments)
  const body = (text, head, end) => { const at = text.indexOf(head); return at < 0 ? '' : text.slice(at + head.length, text.indexOf(end, at)).replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ''); };
  const theirs = body(view, 'function activityFor(w,tick,speed,look){', '\n}\n'), mine = body(mirror, 'export function activityFor(w, tick, speed, look) {', '\n}\n');
  if (!theirs || theirs !== mine) missed.push('view.js activityFor is not core/near-bodies.mjs activityFor');
  // -- CrowdHumans: each body loaded as one draw, played through its PlayerBodies
  inOrder(crowd, ['PlayerBodies.load(bytes, shadows, file, { compactCrowd: true })', 'if (this.activityBank) bodies.useActivities(this.activityBank);', 'this.kinds[i] = bodies;'], 'crowd-humans.ts (load)');
  inOrder(crowd, ['add(id: number, x: number, y: number, z: number, heading: number, speed: number, dt: number, dodge: Readonly<DodgeState> | null = null, activity: ActivityRequest | null = null): boolean {',
    'const index = this.characterIndex(id);', 'const bodies = this.kinds[index];', 'if (this.calls + cost.drawCalls > this.drawBudget) return false;',
    'bodies.add(String(id), x, y, z, heading, speed, dt, undefined, dodge, play);'], 'crowd-humans.ts (add)');
  // -- PlayerBodies: the root where the person stands, turned by the eased heading; the shoes kept up, never the toe correction for a crowd body
  inOrder(player, ["file === PLAYER_BODY_FILE ? mixamoMotions(bytes) : Promise.resolve([] as THREE.AnimationClip[])"], 'player-body.ts (load: no jog for a crowd body)');
  // (made from the crowd's shared prototype, { gltf, release }: core/near-bodies.mjs and tools/game-near-bodies.mjs hand it one)
  inOrder(player, ['private constructor(prototype: CrowdPrototype, shadows: boolean, dodge: GLTF | null, mixamoDodge: THREE.AnimationClip[], driverGait: boolean) {',
    'const gltf = prototype.gltf;', 'this.clips = [...gltf.animations, ...(dodge?.animations ?? []), ...mixamoDodge];'], 'player-body.ts (constructor)');
  assert.ok(mirror.includes('return oneDraw(new PlayerBodies({ gltf, release: () => true }, false, { scene: dodge, animations: [] }, [], false));'), 'core/near-bodies.mjs hands it a prototype');
  inOrder(player, ['body.root.position.set(x, y, z);', 'body.yaw = easeYaw(body.yaw, heading, dt);', 'body.root.rotation.set(0, -body.yaw, 0);',
    'body.mixer.update(Math.max(0, dt));', 'body.feet.update(false, this.supportHeight);', 'body.mixer.update(pose?.freeze ? 0 : Math.max(0, dt));',
    'const running = Boolean(body.actions.jog) && (wanted === "jog" || wanted === "run")', '|| this.driverGait && (wanted === "run" || wanted === "sprint");',
    'body.feet.update(!pose && running, this.supportHeight);'], 'player-body.ts (add)');
  // -- HumanFeet: the shoes, the clearance and the most it lifts
  inOrder(feet, [`const CLEARANCE_M = ${FEET.clearance};`, `const MAX_CORRECTION_M = ${FEET.most};`, 'this.baseY = content.position.y;',
    'const bone = content.getObjectByName(`Bip01_${side}_Foot`);', 'const toe = content.getObjectByName(`Bip01_${side}_Toe0`);', 'if (!bone || !toe) continue;',
    'this.content.position.y = this.baseY;', 'for (const shoe of this.shoes) low = Math.min(low, this.low(shoe, support));',
    'if (Number.isFinite(low) && low < CLEARANCE_M) {', 'this.content.position.y += Math.min(MAX_CORRECTION_M, CLEARANCE_M - low);'], 'human-feet.ts');
  inOrder(feet, ['const list = mesh.skeleton.bones.flatMap((b, i) => b.name.startsWith(`Bip01_${side}_`) && /_Foot$|_Toe/.test(b.name) ? [i] : []);',
    'const bones = new Set(list), candidates: number[] = [];', 'if (weight < 0.5) continue;'], 'human-feet.ts (the shoes)');
  // -- glances.mjs: the head turned about up as its parent sees it, before its own turn
  inOrder(glances, ["const head = root.getObjectByName('Bip01_Head');", 'if (Math.abs(rig.yaw) < .001) return;', 'head.parent.getWorldQuaternion(parent);',
    'up.set(0, 1, 0).applyQuaternion(parent.invert());', 'head.quaternion.premultiply(turn.setFromAxisAngle(up, rig.yaw));'], 'glances.mjs (apply)');
  // -- three.js's mixer: what the core reads of it (the posing itself is held to three's numbers by near-bodies.spec-node.mjs)
  inOrder(three('animation/AnimationMixer.js'), ['this._actions = [];', 'this._nActiveActions = 0;'], 'three AnimationMixer');
  inOrder(three('animation/AnimationAction.js'), ['this._loopCount = - 1;', 'this._effectiveWeight = 1;', 'return ( pingPong && ( loopCount & 1 ) === 1 ) ? duration - time : time;'], 'three AnimationAction');
  inOrder(three('animation/PropertyMixer.js'), ['if ( currentWeight === 0 ) {', 'currentWeight = weight;', 'currentWeight += weight;', 'const mix = weight / currentWeight;',
    'if ( weight < 1 ) {', 'const originalValueOffset = stride * this._origIndex;', 'this._mixBufferRegion( buffer, offset, originalValueOffset, 1 - weight, stride );'], 'three PropertyMixer');
  inOrder(three('math/Quaternion.js'), ['static slerpFlat( dst, dstOffset, src0, srcOffset0, src1, srcOffset1, t ) {', 'if ( w0 !== w1 || x0 !== x1 || y0 !== y1 || z0 !== z1 ) {',
    'if ( dot < 0 ) {', 'let s = 1 - t;', 'if ( dot < 0.9995 ) {', 'const theta = Math.acos( dot );', 's = Math.sin( s * theta ) / sin;', 't = Math.sin( t * theta ) / sin;'], 'three Quaternion.slerpFlat');
  // -- the app: the kit poses as near-pose.mjs (the Node tests hold that to three's numbers), the app places the root as PlayerBodies does
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearBodies.swift'), app = read('visionos/FogCityVision/Sources/NearPeople.swift'), loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift');
  inOrder(kit, ['guard w0 != w1 || x0 != x1 || y0 != y1 || z0 != z1 else { return a }', 'if dot < 0 { x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1; dot = -dot }',
    'if dot < 0.9995 {', 'let theta = acos(dot), sine = sin(theta)'], 'NearBodies.swift (slerpFlat)');
  inOrder(kit, ['if i1 == 0 { return key(0) }', 'if i1 == n { return key(n - 1) }', 'if track.interpolation == 0 { return key(i1 - 1) }'], 'NearBodies.swift (sample)');
  inOrder(kit, ['if cumulative == 0 {', 'acc = incoming', 'cumulative = play.weight', 'cumulative += play.weight', 'let mix = play.weight / cumulative',
    'if cumulative == 0 { continue }', 'if cumulative < 1 {', 'let mix = 1 - cumulative'], 'NearBodies.swift (the mixer)');
  inOrder(kit, ['return low.isFinite && low < clearance ? min(most, clearance - low) : 0'], 'NearBodies.swift (the lift)');
  inOrder(kit, ['var pose = NearPose(id: near.id, body: b, position: SIMD3(near.position.x, near.position.y + body.content.t[1] + lift, near.position.z),'], 'NearBodies.swift (the root lifted)');
  inOrder(app, ['person.entity.transform = Transform(scale: SIMD3(repeating: 1), rotation: simd_quatf(angle: Float(-pose.yaw), axis: SIMD3(0, 1, 0)),'], 'NearPeople.swift (the root)');
  inOrder(loop, ['if let poser = nearPoser { nearBefore = nearNow; nearNow = poser.pose(core.nearPoses()) }'], 'DriveLoop.swift (posed each tick)');
  assert.deepEqual(missed, [], 'lines of the game or of three.js that have moved');
});

test('the fare\'s rider still gets in and out as main.js, vehicle.js, boarding/index.js and the occupants have it', () => {
  const main = read('waterfront/main.js'), vehicle = read('waterfront/vehicle.js'), boarding = read('waterfront/boarding/index.js');
  const occupants = read('waterfront/occupants/index.js'), door = read('waterfront/passenger-door.mjs'), crowd = read('waterfront/promenade/crowd.mjs');
  const mirror = read('visionos/core/boarding.mjs'), core = read('visionos/core/drive-core.mjs');
  const handoff = read('waterfront/boarding/handoff.mjs'), view = read('waterfront/promenade/view.js'), humans = read('src/render/crowd-humans.ts');
  const bodies = read('src/render/player-body.ts');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: the step swings the fare's door before the crowd moves; the frame draws the cab, then the boarding
  inOrder(main, ['const doorEvent = door.step(rider);', 'promenade?.step(car,riding && fare ? {...fare, phase:\'paused\'} : fare,door.fraction,cab.boardPoint,parkLifeCode ? guests.concat(parkLifeCode.eventVisitors()) : guests,'], 'main.js (step)');
  // (doorNow: a mission's guest swings the door by its own clock; the headset has no mission riders, README gap list,
  // so the door is the fare's, door.fraction)
  inOrder(main, ["const guest = riding ? null : missions()?.rider?.() ?? null, doorNow = guest?.in > 0 && guest.in < 1 ? doorFor(guestDoor.mode, guest.in * guestDoor.seconds) : door.fraction;",
    '} else cab.update(rendered.car, rendered.suspension, dt, braking, doorNow);', 'const rider = promenade?.passenger();', 'else cab.boarding.update(dt, {',
    "id:rider?.id, mode:rider?.state==='boarding'?rider.entryMode:rider?.state==='exiting'?rider.exitMode:null,",
    't:rider?.t ?? 0, groundY:rider?.y, handoff:promenade?.group.userData.passengerHandoff,'], 'main.js (frame)');
  // -- vehicle.js: the occupants hang in the sprung body; the door the hand follows; the body placed with the crossing's drop
  inOrder(vehicle, ['body.add(occupants.group);', "const door = model.getObjectByName(cabin.frontRight ? 'door_FR' : 'door_RR');", 'const boarding = createBoarding({ occupants, door, move: doorMove });',
    'const crossingDrop=.172*crossingBlend(c.x,c.z);', 'const pose = placeVehicle(chassis, body, c, susp, landingPlane ? null : vehicleSurface, .205 - crossingDrop);',
    'if (door) door.rotation.y = door.userData.openAngle * doorFraction;'], 'vehicle.js');
  // -- the boarding: what it reads of the occupants and the door, and where it takes the walker's last pose
  // (the model's own angle, which core/boarding.mjs's door carries in its userData; `move`, an open car's own door move:
  // the taxi is open, so readDoorMove gives the game's doorMove of its rear right door and that seat's hip, which the
  // boarding record carries as measures (tools/cab-model.mjs cabDoorMeasures) and core/boarding.mjs makes again)
  inOrder(boarding, ['export function readDoorMove(model, cabin) {', "if (cabin?.bodyStyle !== 'convertible') return null;", 'const seat = cabin.frontRight ?? cabin.rearRight;',
    "return doorMove(readDoors(model, { R: cabin.frontRight ? 'door_FR' : 'door_RR' }).R, seat?.hip);",
    'export function createBoarding({ occupants, door = null, move = null } = {}) {'], 'boarding/index.js (the door move)');
  inOrder(boarding, ["if (mode === 'board' || mode === 'door-in') {", 'const last = handoff?.lastWalker(id);', "if (mode === 'door-in') moveKeys = doorInKeys(move.layout, walkerStance(last));"], 'boarding/index.js (getting in from the walker)');
  inOrder(read('waterfront/promenade/index.js'), ["entryMode:state.doorMove?'door-in':'board',exitMode:state.doorMove?'door-out':'alight',"], 'promenade/index.js (the ways in and out)');
  inOrder(mirror, ["import { doorMove } from '../../waterfront/boarding/door-move.mjs';", 'const measured = data.doorMove ?? null;',
    'const move = measured ? doorMove(measured.door ?? undefined, measured.hip ?? undefined) : null;', 'const boarding = createBoarding({ occupants, door, move });',
    "handed = (mode === 'board' || mode === 'door-in') && handoff.lastWalker(passenger.id) ? passenger.id : -1;"], 'core/boarding.mjs (the door move)');
  inOrder(read('visionos/core/fare-session.mjs'), ["entryMode: state.doorMove ? 'door-in' : 'board', exitMode: state.doorMove ? 'door-out' : 'alight',"], 'core/fare-session.mjs (the ways in and out)');
  inOrder(boarding, ['if (door && Number.isFinite(door.rotation.y)) return door.rotation.y / (door.userData.openAngle || DOOR.openAngle);', 'return doorFor(mode, t) ?? 0;'], 'boarding/index.js (the door)');
  inOrder(boarding, ['update(dt, { id = null, mode = null, t = 0, groundY, handoff = null } = {}) {', 'if (!mode || id == null) { release(); return; }',
    'if (claimed && (claimedId !== id || claimedMode !== mode)) release();', 'const parent = occupants.group;', 'groundFrame(parent, groundY, G);',
    'const body = occupants.claimRider(id);', 'if (!body) return;', 'rig = createRiderRig(body.root, body.poses);', 'const last = handoff?.lastWalker(id);',
    '} else if (handoff) {', 'const time = Math.max(0, t);', 'const fromW = from ? 1 - smooth(time / BLEND_IN_S) : 0;'], 'boarding/index.js (update)');
  // -- the walker handed over (core/boarding.mjs walker and its handoff; NearPoser.walker): what the
  // game's handoff keeps of the walker it draws, the passenger's walker drawn with no glance
  inOrder(handoff, ['if (!last || last.pose.names.length !== n) last = { id, matrixWorld: new T.Matrix4(), pose: { names: [], pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3) } };',
    'last.matrixWorld.copy(root.matrixWorld);', 'bones.forEach((b, i) => { last.pose.names[i] = b.name; b.position.toArray(last.pose.pos, i * 3); b.quaternion.toArray(last.pose.quat, i * 4); b.scale.toArray(last.pose.scale, i * 3); });',
    'lastWalker(id) { return last && last.id === id ? last : null; },'], 'boarding/handoff.mjs');
  inOrder(view, ['const passengerHandoff=createPassengerHandoff();group.userData.passengerHandoff=passengerHandoff;', 'if(!w.jog&&w!==pas){', 'glances.apply(root,glanceYaw(w,-root.rotation.y,car,time-hornAt,y,player),dt,wasNear);',
    'if(w===pas)passengerHandoff.walker(w.id,humans.rootOf(rigId),dt);'], 'promenade/view.js (the passenger\'s walker kept)');
  inOrder(humans, ['rootOf(id: number): THREE.Object3D | null {', 'return this.kinds[this.characterIndex(id)]?.rootOf(String(id)) ?? null;'], 'crowd-humans.ts (the walker\'s root)');
  inOrder(bodies, ['const content = cloneSkinned(this.gltf.scene);', 'root.add(content);', 'body.root.position.set(x, y, z);', 'body.root.rotation.set(0, -body.yaw, 0);'], 'player-body.ts (the root where the walker stands, its content within)');
  inOrder(occupants, ['export function riderFileFor(id){return RIDER_FILES[characterFor(id,RIDER_FILES.length)];}', 'return {root:claimed.root,mesh:claimed.mesh,poses:claimed.poses,file:claimed.file};'], 'occupants/index.js');
  inOrder(door, ['fraction = doorFor(mode, time) ?? 0;'], 'passenger-door.mjs');
  // (the walker is hidden while the boarding has the body)
  inOrder(crowd, ["p.state='boarding';p.boardT=0;p.visible=false;"], 'promenade/crowd.mjs');
  // -- the mirror
  inOrder(mirror, ['door.rotation.y = door.userData.openAngle * doorFraction;', "const mode = passenger?.state === 'boarding' ? passenger.entryMode : passenger?.state === 'exiting' ? passenger.exitMode : null;",
    'if (mode && car) placeVehicle(chassis, sprung, car, suspension, null, drawLift(car));', 'boarding.update(0, { id: passenger?.id, mode, t: passenger?.t ?? 0, groundY: passenger?.y, handoff });'], 'core/boarding.mjs');
  inOrder(mirror, ['lastWalker: (id) => (last && last.id === id ? last : null),', 'pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3)',
    'last = { id, matrixWorld: new T.Matrix4().fromArray(values, 0), pose };'], 'core/boarding.mjs (the walker kept as the handoff keeps it)');
  inOrder(mirror, ['const drawLift = (c) => 0.205 - 0.172 * crossingBlend(c.x, c.z);'], 'core/boarding.mjs (the lift)');
  inOrder(core, ['fileFor: (id) => RIDER_FILES[characterFor(id, RIDER_FILES.length)],', 'if (crowd && nearBodies) stepNear();',
    'if (boarding) boarding.step(shift && crowd ? shift.rider() : null, car, suspension, shift ? shift.door : 0);'], 'drive-core.mjs');
  inOrder(core, ["return rider?.state === 'approaching' ? rider.id : -1;"], 'drive-core.mjs (the walker asked for)');
  // -- the app: read each tick, the top joint from the cab body's frame into the entity's
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift'), rider = read('visionos/FogCityVision/Sources/CabRider.swift');
  inOrder(loop, ['if posesBoarding { boardingBefore = boardingNow; boardingNow = core.boardingPose() }', 'if posesBoarding, frame.riderState == .approaching { handWalker() }',
    'boarding = BoardingPose.between(boardingBefore, boardingNow, alpha)'], 'DriveLoop.swift');
  const poser = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearBodies.swift');
  inOrder(poser, ['public func walker(_ pose: NearPose) -> [Double]? {', 'let y = pose.position.y - body.content.t[1] - pose.lift', 'let local = body.parents[j] < 0 ? Self.decompose(unchain * joint.matrix) : joint'], 'NearBodies.swift (the walker handed over)');
  inOrder(rider, ['skin.entity.jointTransforms = skin.rests', 'if skin.tops.contains(k) { place = Transform(matrix: skin.unplace * place.matrix) }'], 'CabRider.swift');
  assert.deepEqual(missed, [], 'lines of the game that have moved');
});

test('the tyres still lay their marks and a controller still pulses as main.js, tire-trails.js and gamepad-feedback.mjs have them', () => {
  const main = read('waterfront/main.js'), trails = read('waterfront/tire-trails.js');
  const mirror = read('visionos/core/tyre-marks.mjs'), core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: the view made on the ground and the kerbs; ticked right after the jolt and the put-back;
  // emptied by recoverCab and the restart; a pulse played while the pad drives, then none for six ticks
  inOrder(main, ['const trails = createTireTrails(scene, (x, z) => highwayLevel(x, z, car?.y ?? 0, ground(x, z)), curbs);'], 'main.js (the view)');
  inOrder(main, ['suspension = collisionJolt(suspension, before, advanced, contacts, DT);', "else if (crashReset(suspension) || (race.autoRejoin?.() && !(race.resetHelp?.() === 'stuck' && trainer.info().holding)) || wrecks.due()) { recover(); wrecks.repair((riding ? riding.view : cab).body); return; }",
    'const tires = tireFeedback(car, suspension, input.brake, wetness, roadFeel.wheels, { ...limits, throttle: input.throttle, puddleAt: tirePuddleAt });',
    'trails.tick(tires, DT);', "mode === 'driver' &&", 'gamepadDriving &&', 'simTick >= nextPulse &&',
    'const pulse = impactFeedback(suspension, previousSuspension, car, before);', 'if (pulse) {', 'nextPulse = simTick + 6;',
    "actuator.playEffect('dual-rumble', pulse).catch(() => {});"], 'main.js (step)');
  inOrder(main, ['previousSprings = suspension;', 'trails.reset();', 'function reset(s, targetRoute=route) {', 'trails.reset();', 'gamepadDriving = false;', 'nextPulse = 0;'], 'main.js (recoverCab, restart)');
  inOrder(main, ['function manualInput(pad) {', 'const wheel = Math.abs(axis) > 0.1 ? (Math.sign(axis) * (Math.abs(axis) - 0.1)) / 0.9 : 0;',
    'if (!pad || keys.size || touch.active) gamepadDriving = false;',
    'else if (wheel || (walking.player && Math.abs(pad.axes[1] ?? 0) > .14) || [PAD.a, PAD.b, 5, 6, 7].some((i) => pad.buttons[i]?.value > 0.05)) {', 'gamepadDriving = true;'], 'main.js (manualInput)');
  // -- tire-trails.js: the ring, its six vertices a quad, the three writes watched, what it draws and the stripe's edge
  inOrder(trails, ['const SEGMENTS = 1280,', 'LIFETIME = 32;', 'export function createTireTrails(scene, ground, curbs) {',
    "geometry.setAttribute('position', position);", "geometry.setAttribute('color', tint);",
    "pavement: new T.Color(0.025, 0.022, 0.02),", "meadow: new T.Color('#5c6142'),", "sand: new T.Color('#978466'),", "wetland: new T.Color('#655949'),",
    'const opacity = { pavement: 0.6, meadow: 0.16, sand: 0.25, wetland: 0.24 };',
    'for (let n = 0; n < SEGMENTS; n++) uv.set([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], n * 12);',
    'const imprint = document.createElement(\'canvas\');', 'imprint.width = 32;', 'imprint.height = 1;',
    "edge.addColorStop(0, 'rgba(255,255,255,0)');", "edge.addColorStop(0.18, 'white');", "edge.addColorStop(0.81, 'white');", "edge.addColorStop(1, 'rgba(255,255,255,0)');",
    'map: new T.CanvasTexture(imprint),', 'vertexColors: true,', 'transparent: true,', 'depthWrite: false,', 'side: T.DoubleSide,',
    "streaks.name = 'Tire impressions';"], 'tire-trails.js (the view)');
  inOrder(trails, ['for (const point of [0, 1, 2, 0, 2, 3]) {', 'position.setXYZ(index, ...corners[point]);', 'tint.setXYZW(index, color.r, color.g, color.b, alpha);',
    'geometry.setDrawRange(0, used * 6);', 'for (let j = i * 6; j < i * 6 + 6; j++) tint.setW(j, alpha);', 'streaks.visible = time - lastMark < LIFETIME;',
    'function reset() {', 'geometry.setDrawRange(0, 0);', 'streaks.visible = droplets.visible = false;'], 'tire-trails.js (the writes)');
  // (no other write to the ring's position or colour than the three watched)
  const writes = [...trails.matchAll(/\b(position|tint)\.(set\w*|array)\b/g)].map((m) => m[0]);
  assert.deepEqual([...new Set(writes)].sort(), ['position.setXYZ', 'tint.setW', 'tint.setXYZW'], 'tire-trails.js writes its ring another way');
  // -- the mirror and the core
  inOrder(mirror, ["watch(position, 'setXYZ');", "watch(tint, 'setXYZW');", "watch(tint, 'setW');", 'for (const corner of [v, v + 1, v + 2, v + 5]) {'], 'core/tyre-marks.mjs');
  inOrder(mirror, ['export const MARK_IMPRINT = Object.freeze({ width: 32, stops: Object.freeze([[0, 0], [0.18, 1], [0.81, 1], [1, 0]]) });'], 'core/tyre-marks.mjs (the edge)');
  inOrder(core, ['const trails = harness || options.tyreMarks === false ? null : createSliceTrails((x, z) => highwayLevel(x, z, car?.y ?? 0, ground(x, z)), kerbContact);', 'trails?.reset();', 'padDriving = false;', 'nextPulse = 0;'], 'drive-core.mjs (made, emptied)');
  inOrder(core, ['if (!harness && !crashReset(suspension)) {', 'const tires = tireFeedback(car, suspension, input.brake, wetness, roadFeel.wheels, { ...limits, throttle: input.throttle });',
    'trails?.tick(tires, DT);', 'if (padDriving && tick + 1 >= nextPulse) {', 'const pulse = impactFeedback(suspension, previousSuspension, car, before);',
    "if (pulse) { nextPulse = tick + 1 + 6; events.push({ type: 'rumble', ...pulse }); }"], 'drive-core.mjs (the step)');
  inOrder(core, ['if (Object.values(keys).some(Boolean)) padDriving = false;', 'if (wheel || pad.a || pad.b || [pad.rb, pad.lt, pad.rt].some((value) => finite(value) > 0.05)) padDriving = true;'], 'drive-core.mjs (who drives)');
  // -- the app: read when the version moves; the quad's u as the game's uv
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/TyreMarks.swift');
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  inOrder(loop, ['guard marksInfo != nil, frame[.marks] != marksSeen else { return }', 'marks.append(core.tyreMarks())'], 'DriveLoop.swift');
  inOrder(kit, ['public static let cornerU: [Float] = [0, 1, 1, 0]'], 'TyreMarks.swift');
  inOrder(session, ['case "rumble": if model.rumble, let pulse = RumblePulse(event) { input.rumble(pulse) }', 'tyreMarks?.update(out.marks)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game that have moved');
});

test('the soil the tyres lift is still thrown and drawn as soil.mjs, soil-view.js and tire-trails.js have it, and read and drawn here as the core and the app have it', () => {
  const view = read('waterfront/contact-effects/soil-view.js'), trails = read('waterfront/tire-trails.js');
  const mirror = read('visionos/core/tyre-marks.mjs'), core = read('visionos/core/drive-core.mjs');
  const normal = read('node_modules/three/src/renderers/shaders/ShaderChunk/defaultnormal_vertex.glsl.js');
  const facing = read('node_modules/three/src/renderers/shaders/ShaderChunk/normal_fragment_begin.glsl.js');
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/TyreSoil.swift'), loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift');
  const app = read('visionos/FogCityVision/Sources/TyreSoilView.swift'), session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the game: a view made and ticked with the soil, emptied with it; three meshes named by kind, the
  // grass two-sided; each bit's matrix and its palette colour faded toward the turf, in the soil's order
  inOrder(trails, ['const soil = createSoil(ground),', 'soilView = createSoilView(scene, soil);', 'soil.tick(patches, dt);', 'soilView.update();',
    'function reset() {', 'soil.reset();', 'soilView.update();'], 'tire-trails.js (the soil)');
  inOrder(view, ['const PALETTE = {', 'earth: {', 'meadow: [', 'sand: [', 'wetland: [', "const TURF = '#4d6b2b';",
    "side: kind === 'earth' ? T.FrontSide : T.DoubleSide,", 'const mesh = new T.InstancedMesh(geometries[kind], material, soil.capacity);',
    'mesh.castShadow = false;', "mesh.name = 'Tyre ' + kind;"], 'soil-view.js (the meshes)');
  inOrder(view, ['for (const q of soil.particles) {', 'if (!q) continue;', 'i = n[q.kind]++;', 'mesh.setMatrixAt(i, matrix);',
    "const set = q.kind === 'earth' ? colors.earth[q.surface] ?? colors.earth.meadow : colors[q.kind];",
    'tint.copy(set[Math.floor(q.tone * set.length) % set.length]);', 'if (fade < 1) tint.lerp(turf, 1 - fade);', 'mesh.setColorAt(i, tint);',
    'mesh.count = n[kind];', 'mesh.visible = n[kind] > 0;', 'return { update, meshes };'], 'soil-view.js (the update)');
  // (three's instanced normal and its two-sided lighting, which the kit's corners and backs follow)
  inOrder(normal, ['mat3 im = mat3( instanceMatrix );', 'transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );',
    'transformedNormal = im * transformedNormal;'], 'three defaultnormal_vertex');
  inOrder(facing, ['float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', '#ifdef DOUBLE_SIDED', 'normal *= faceDirection;'], 'three normal_fragment_begin');
  // -- the core: the view's meshes read whole; the palette from a second view; the version and the bridge
  inOrder(mirror, ["export const SOIL_SURFACES = Object.freeze(['meadow', 'sand', 'wetland']);",
    'const view = createSoilView({ add: (o) => added.push(o) }, { capacity: particles.length, particles, opacity: () => fade });',
    "const soilMeshes = SOIL_KINDS.map((kind) => added.find((o) => o.name === 'Tyre ' + kind));",
    'if (soil || soilShown) soilVersion++;', 'for (const e of MATRIX_AT) out[at++] = m[i * 16 + e];',
    'const found = decodeColour(colours[i], rows, palette.turf);', 'if (soilShown) soilVersion++;'], 'core/tyre-marks.mjs (the soil)');
  inOrder(mirror, ['const MATRIX_AT = Object.freeze([0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]);'], 'core/tyre-marks.mjs (the matrix)');
  inOrder(core, ["'soil',", 'soil: trails ? trails.soilVersion() : 0,', 'tyreSoilInfo: () => trails?.soilInfo() ?? null,'], 'drive-core.mjs (the soil)');
  // -- the kit and the app: three's corners and normals, the backs turned round, the fade's uv; read when the version moves
  inOrder(kit, ['let lengths = SIMD3<Float>(max(simd_length_squared(x), 1e-12), max(simd_length_squared(y), 1e-12), max(simd_length_squared(z), 1e-12))',
    'let corner: SIMD3<Float> = place + px + py + pz', 'let turned: SIMD3<Float> = nx + ny + nz',
    'if shape.doubleSided { vertices[at + corners + c] = ParkVertex(position: corner, normal: -normal) }'], 'TyreSoil.swift (the corners)');
  inOrder(kit, ['let u = 0.25 + 0.5 * (1 - min(max(share, 0), 1))', 'let v = 1 - (Float(row) * high + high / 2) / (rows * high)'], 'TyreSoil.swift (the colour)');
  inOrder(kit, ['out.append(UInt32(back + shape.indices[t]))', 'out.append(UInt32(back + shape.indices[t + 2]))', 'out.append(UInt32(back + shape.indices[t + 1]))'], 'TyreSoil.swift (the backs)');
  inOrder(loop, ['guard soilInfo != nil, frame[.soil] != soilSeen else { return }', 'soil = core.tyreSoil()'], 'DriveLoop.swift');
  inOrder(app, ['entity.components.set(DynamicLightShadowComponent(castsShadow: false))', 'sampler.minFilter = .linear', 'sampler.magFilter = .linear',
    'sampler.mipFilter = .notMipmapped', 'pbr.faceCulling = .back'], 'TyreSoilView.swift');
  inOrder(session, ['tyreMarks?.update(out.marks)', 'tyreSoil?.update(out.soil)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game that have moved');
});

test('the reset prompt is still asked, worded, kept and answered as main.js, reset-hint-view.js and race/index.js have it', () => {
  const main = read('waterfront/main.js'), view = read('waterfront/reset-hint/reset-hint-view.js'), race = read('waterfront/race/index.js');
  const core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: asked once a tick after the jolt, before a put-back (a flipped car's, or the race's own)
  inOrder(main, ['const resetHint = createResetHintView({ parent: $(\'race-count\')?.parentElement ?? document.body, storage: store, onReset: () => recover() });',
    'suspension = collisionJolt(suspension, before, advanced, contacts, DT);',
    // (wrecks.busy: the rockets' wreck physics, handlingDoor: the driver's own door, kinds: the ray gun's shots, none of them
    // carried, README gap list; the course list, race.listOpen, is the app's pause card, which pauses the drive; since Dec 30
    // a page up or a card holding the pad's buttons while the prompt is not shown counts as a menu too, gears is a smart
    // trainer's d-pad, onFoot the player out of the car: the app's cards pause the drive, and it has neither trainer nor feet)
    "resetHint.update({ car, tumble: suspension.tumble ?? null, resetIn: resetIn(suspension) ?? race.rejoinIn?.() ?? null, throttle: input.throttle, driving: !walking.player && !aboard && !wrecks.busy() && !handlingDoor && (mode === 'driver' || Boolean(suspension.tumble)), held: race.brakesHeld(), race: race.resetHelp?.() ?? null, racing: race.racing(), menuOpen: pageUp() || race.listOpen() || (padInMenu && !resetHint.shown), kinds: gunplay?.kinds, gears: trainer.dpad() && !walking.player && !(gunplay?.armed || gunplay?.down), onFoot: Boolean(walking.player) && !aboard && !handlingDoor && !gunplay?.armed, dt: DT });",
    "else if (crashReset(suspension) || (race.autoRejoin?.() && !(race.resetHelp?.() === 'stuck' && trainer.info().holding)) || wrecks.due()) { recover(); wrecks.repair((riding ? riding.view : cab).body); return; }"], 'main.js');
  // -- the view: what it reads and keeps, and the controller's reset (d-pad up while the player drives)
  inOrder(view, ['let hint = createResetHint(readResetHint(storage));', 'const down = Boolean(pad?.buttons?.[RESET_HINT.padButton]?.pressed);',
    'const r = stepResetHint(hint, s);', 'hint = r.hint;', 'if (r.save) writeResetHint(storage, r.save);', 'draw(r.reason, r.countdown, Boolean(s.racing), r.tip);',
    "if (edge && (s.driving || s.onFoot) && !s.menuOpen && padUp({ kinds: s.kinds, asked: shown, gears: s.gears }) === 'reset' && onReset) { padResets++; onReset(); }"], 'reset-hint-view.js');
  // (d-pad up resets unless the prompt is not asking and the ray gun is out (a shot) or a smart trainer rides (a harder gear):
  // the drive has neither, so it always resets; nor does it go on foot)
  assert.ok(read('waterfront/pad-buttons.mjs').includes("export const padUp = ({ kinds = false, asked = false, gears = false } = {}) => asked ? 'reset' : kinds ? 'shot' : gears ? 'gear' : 'reset';"), 'pad-buttons.mjs padUp');
  inOrder(view, ['const words = resetHintText(reason, { device, racing, countdown });', "tap.hidden = device !== 'touch';", "title.hidden = device === 'touch';", 'tip.hidden = !withTip;'], 'reset-hint-view.js (draw)');
  // -- the race: its help while it races, and the put-back it asks for
  inOrder(race, ["resetHelp: () => (state.phase === 'racing' ? help.offer : null),", "rejoinIn: () => (state.phase === 'racing' ? help.rejoinIn : null),",
    "autoRejoin: () => state.phase === 'racing' && help.auto,"], 'race/index.js');
  // -- the core
  inOrder(core, ["if (!harness) stepPrompt(input.throttle, !driver || Boolean(suspension.tumble));", 'if (!harness && !crashReset(suspension)) {'], 'drive-core.mjs (the step)');
  inOrder(core, ["const offer = race ? (racing ? help.offer : null) : help.offer === 'off' ? 'off' : null;",
    'car, tumble: suspension.tumble ?? null, resetIn: resetIn(suspension) ?? (offer ? help.rejoinIn ?? null : null),',
    'throttle, driving, held: race ? race.held() : false, race: offer, dt: DT,', 'const r = stepResetHint(resetHint, asked);',
    'if (r.save) writeResetHint(hintStore, r.save);'], 'drive-core.mjs (the prompt)');
  inOrder(core, ["const putBack = help.auto && (race ? race.racing() : help.offer === 'off' || !up);"], 'drive-core.mjs (the race\'s put-back)');
  // -- the app: the words for the control in use, the touch screen's button, the controller's d-pad up
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift'), fields = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveFields.swift');
  const input = read('visionos/FogCityVision/Sources/GameInput.swift'), panels = read('visionos/FogCityVision/Sources/Panels.swift');
  inOrder(loop, ['core.keep(kept)', 'if frame[.resetHint] > 0, let words = core.resetHintWords() { hud.reset = ResetPrompt(words, device: device) }'], 'DriveLoop.swift');
  inOrder(fields, ['tip = words.tip ? w.tip : nil', 'button = device == .touch'], 'DriveFields.swift');
  inOrder(input, ['|| (now.up && !lastButtons.up) { out.append(.recover) }'], 'GameInput.swift');
  inOrder(panels, ['if prompt.button {', 'Text(prompt.title)', 'Text(prompt.detail)', 'if let tip = prompt.tip {'], 'Panels.swift');
  assert.deepEqual(missed, [], 'lines of the game that have moved');
});

// ---------- the fare run round a shift ----------
// visionos/core/fare-run.mjs runs the game's sticky/fare-run.mjs, combo.mjs, store.mjs and
// lively-fares/show.mjs as they are; the glue round them is the two page modules' own
// (sticky/index.js and lively-fares/index.js), mirrored there. fare-run.spec-node.mjs holds the
// mirror to both pages, untouched, over a shift; this fails first when a line it copies moves.
test('the fare run is still stepped, paid, asked for, worded and shown as sticky/index.js and lively-fares/index.js have it', async () => {
  const { FARE_RUN, FARE_RUN_WORDS } = await import('../core/fare-run.mjs');
  const main = read('waterfront/main.js'), sticky = read('waterfront/sticky/index.js'), lively = read('waterfront/lively-fares/index.js');
  const core = read('visionos/core/drive-core.mjs'), run = read('visionos/core/fare-run.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: what the two pages are handed each frame (fare-run.mjs's `look`), and what they may ask of the game
  inOrder(main, ['const sticky = attachSticky({', 'get: () => ({ mode, car, view: viewHeading(camera.matrixWorld.elements), fare, target: fareTarget(fare), receipt: lastReceipt, walking: walking.player,',
    'hail: nearbyHail, waiting: waitingFor, rider: promenade?.passenger()?.state,', "vehicles: traffic.vehicles, menuOpen: !$('options').hidden }),",
    'requestRider, nextRider: () => { if (canRequestRider() && !dailyOn()) acceptHail(null); },',
    'attachLivelyFares({ params, get: () => ({ mode, fare, rider: promenade?.passenger()?.state, target: fareTarget(fare) }) });'], 'main.js');
  // -- sticky/index.js S1: begin, ask, the next rider offered just ahead, the end (a card, or a note), the stop
  inOrder(sticky, ['let shift = createShift(), style = createStyle();', 'const NEXT_S = 10, NEXT_EVERY_MS = 300;',
    'function offerNext(g, dt) {', 'if (nextLeft <= 0) return;', 'nextLeft -= dt;', 'if (now < nextTry) return;', 'nextTry = now + NEXT_EVERY_MS;',
    'if (nextLeft <= 0 || !shift.on || shift.done || g.target || missionLive(globalThis.__fogMissions)) { nextLeft = 0; return; }', 'if (mayAskRider(g)) act.nextRider?.();',
    'function beginShift(ask) {', 'clearCard();', 'shift = startShift(store.read().bestShift);', 'style = createStyle();', 'if (ask) {', 'seen.asked = true; askRider(); }',
    'function askRider() {', 'seen.askAt = performance.now();', 'if (mayAskRider(get())) act.requestRider();'], 'sticky/index.js (offer, begin, ask)');
  inOrder(sticky, ['function endShift() {', 'const { best, isBest } = store.shift(shift.cents, shift.fares.length);', 'if (!shiftCardFits(get())) {',
    "showFinishNote('Shift total ' + shiftDollars(shift.cents), shift.fares.length + (shift.fares.length === 1 ? ' fare' : ' fares') + (isBest ? ' · New best!' : ' · best ' + shiftDollars(best)), '', 'Shift');",
    'shift = createShift();\n      return;',
    "const again = el('button', { className: 'go', textContent: 'Again' }), race0 = el('button', { textContent: 'Race' }), done = el('button', { textContent: 'Drive free' });",
    'again.onclick = () => beginShift(true);', 'done.onclick = () => { clearCard(); shift = createShift(); };',
    "showCard('sticky-shift-card', el('small', { textContent: shift.fares.length + (shift.fares.length === 1 ? ' fare · ' : ' fares · ') + clockText(shift.t) }),",
    "el('h2', {}, 'Shift total ' + shiftDollars(shift.cents), el('span', { className: 'best', textContent: isBest ? 'New best!' : 'Best ' + shiftDollars(best) })),",
    "...(shift.fares.length > 1 ? [el('div', { className: 'fares', textContent: shift.fares.map((f) => shiftDollars(f.total) + (f.multiplier > 1 ? ' ×' + f.multiplier : '')).join('  ·  ') })] : []),",
    'shift = { ...shift, on: false, shown: true };'], 'sticky/index.js (endShift)');
  inOrder(sticky, ['row: () => (shift.on && !shift.done ? shift.row : 0),', 'stopShift: () => { if (shift.on) shift = createShift(); seen.asked = false;'], 'sticky/index.js (api)');
  inOrder(sticky, ['export const FINISH_NOTE_MS = 7000;', 'const REST_MS = 20_000;'], 'sticky/index.js (its times)');
  inOrder(sticky, ['function fareFrame(g, dt, paused) {', 'const fare = g.fare, phase = fare?.phase ?? null, trip = fare?.tripId ?? null;',
    "if (card?.dataset.kind === 'sticky-shift-card' && shiftCardLeaves(g)) { clearCard(); shift = createShift(); }",
    "if (!shift.on && !card && trip && (phase === 'pickup' || phase === 'drop')) beginShift(false);",
    "if (shift.on && phase === 'pickup' && trip) shift = bookedFare(shift, trip);",
    "if (shift.on && phase === 'drop' && shift.current?.tripId !== trip) {", 'const metres = fare.drop && fare.pickup ? Math.abs(fare.drop.s - fare.pickup.s) : 800;',
    'shift = boarded(shift, { tripId: trip, metres, sequence: shift.fares.length });', "if (style.sinceHit > 6) events.push({ type: 'stop' });",
    'if (g.receipt && g.receipt !== seen.receipt) {', 'seen.receipt = g.receipt;', 'if (shift.on && shift.current && trip === shift.current.tripId) {',
    'if (g.receipt.depleted) shift = dropFare(shift, trip);', "if (style.sinceHit > 6) shift = styleEvents(shift, [{ type: 'stop' }]);",
    'const bumps = globalThis.__fogBumps?.count(trip) ?? null;', 'if (bumps !== null) shift = { ...shift, current: { ...shift.current, bumps, tip: globalThis.__fogBumps.tip(trip) } };',
    'const r = settleFare(shift, trip, g.receipt.amount);', 'shift = r.shift;', "if (r.pay.extra) Promise.resolve(meter.adjust('sticky:' + trip, r.pay.extra)).catch(() => {});",
    'seen.restAt = performance.now();', "if (g.mode === 'driver' && !document.body.classList.contains('daily-on')) nextLeft = NEXT_S;",
    "if (shift.on && shift.current && (!trip || trip !== shift.current.tripId || phase === 'expired')) shift = dropFare(shift, shift.current.tripId);",
    "if (shift.on && shift.booked && (trip !== shift.booked.tripId || phase !== 'pickup')) shift = unbookFare(shift, shift.booked.tripId);",
    'seen.trip = trip; seen.phase = phase;', 'if (events.length) shift = styleEvents(shift, events);', "if (!paused) shift = tickShift(shift, dt, { tour: g.mode === 'tour' });",
    'if (!paused) offerNext(g, dt);', 'if (g.target || trip) seen.asked = false;',
    'if (!paused && seen.asked && shift.on && !shift.done && !g.target && !trip && performance.now() - seen.askAt > 6000) askRider();',
    'if (shift.on && !shift.done && !seen.asked && !g.target && !shift.current && shift.fares.length && nextLeft <= 0 && performance.now() - seen.restAt > REST_MS) { store.shift(shift.cents, shift.fares.length); api.stopShift(); }',
    'if (shift.on && shift.done) endShift();'], 'sticky/index.js (fareFrame)');
  inOrder(sticky, ['function tick(now, dt) {',
    "const paused = g.mode === 'intro' || g.menuOpen || document.hidden || Boolean(globalThis.__fogPlayground?.mapOpen?.());",
    'if (shift.on && g.vehicles) for (const v of g.vehicles) {',
    'if (!v.active || v.taken || Math.abs(c.x - g.car.x) > 30 || Math.abs(c.z - g.car.z) > 30) continue;',
    'bodies.push({ key: v.id, x: c.x, z: c.z, heading: c.heading, vx: Math.sin(c.heading) * c.speed, vz: -Math.cos(c.heading) * c.speed, hl: v.model?.dimensions?.halfLength ?? 2.3, hw: v.model?.dimensions?.halfWidth ?? .95 });',
    'const st = stepStyle(style, g.car, paused ? 0 : dt, bodies);', 'style = st.style;', "if (shift.on && info.phase === 'idle' && st.events.length && !g.walking) {",
    'shift = styleEvents(shift, st.events);', 'const e = st.events.at(-1);',
    "moveNote = { text: LABELS[e.type] + (e.type === 'crash' || e.type === 'scare' ? ' · combo lost' : ' · ×' + multiplier(shift.chain)), until: now + 1800 };",
    "if (info.phase === 'idle' && !g.fare?.parkRide) { fareFrame(g, dt, paused || mission); stallFrame(g, dt, paused || mission); }", 'hud(g, now, mission);'], 'sticky/index.js (tick)');
  // -- its hud: the ride box with a rider in the car (ride-box.mjs), else only a move just made with its combo
  inOrder(sticky, ['function hud(g, now, mission = false) {', 'const on = shift.on && !card && !mission;', 'if (!on) return;',
    'const m = multiplier(shift.chain), mood = cur && cur.tripId !== toldTrip && MOODS.find((x) => x.id === cur.mood);',
    'if (cur?.tripId !== moodTrip) { moodTrip = cur?.tripId; moodUntil = now + 6000; }', 'const moodOn = Boolean(mood) && now < moodUntil;',
    "const key = [cur ? Math.ceil(cur.left) : '-', m, cur && g.fare ? priceFare(g.fare) : shift.cents, moodOn, moveNote && now < moveNote.until ? moveNote.text : ''].join('|');",
    'if (farePanel.dataset.key === key) return;', 'if (cur) {', 'const cents = payFor(cur, priceFare(g.fare), shift.chain, shift.row).total;',
    "rideBox.paint(cur, { cents, cashText: shiftDollars(cents), clockText: clockText(cur.left), m: m * rowPay(shift.row), tick: (step) => cue('tick', step), move: moveNote && now < moveNote.until ? moveNote.text : '' });",
    "if (moodOn && !told) farePanel.append(el('div', { className: 'mood', textContent: mood.name }));",
    "const move = moveNote && now < moveNote.until ? moveNote.text : '';",
    "farePanel.replaceChildren(...(m > 1 && move ? [el('div', { className: 'row' }, el('span', { className: 'combo x' + m, textContent: '×' + m }))] : []),",
    "...(move ? [el('div', { className: 'moves', textContent: move })] : []));"], 'sticky/index.js (hud)');
  // -- lively-fares/index.js: its frame, its read of the sticky loop, what each cue puts up and for how long
  inOrder(lively, ['.lively-glow{animation:lively-glow 1.2s ease-out 1}'], 'lively-fares/index.js (the flourish)');
  inOrder(lively, ["const nextTag = el('div', { id: 'lively-next', textContent: 'Next fare' });", 'function say(who, text, seconds) {',
    "caption.replaceChildren(el('b', { textContent: who }), el('span', { textContent: '“' + text + '”' }));",
    "case 'caption': say(c.who, c.text, c.seconds); break;", 'if (c.bumps !== undefined) {',
    "tip.replaceChildren('+' + dollars(c.total), el('small', { className: 'bumps' }, face, resultLine(c.bumps, c.tip)));",
    "else tip.replaceChildren('+' + dollars(c.cents || c.total), el('small', { textContent: c.cents ? 'Tip · total ' + dollars(c.total) : 'Fare paid' }));",
    'flash(tip, 1.9); bills((c.tip ?? c.cents) > 0 ? 7 : 3);', "case 'rating': rating.replaceChildren(el('i', { textContent: c.text.slice(0, 5) }), ' ' + c.word); flash(rating, 2.6); break;",
    "case 'parting': say(mood?.name ?? 'Passenger', c.text, 3.2); break;", "case 'next': {", 'flash(nextTag, 2.6);',
    'function readSticky(force) {', 'if (!force && now - stickyAt < 250) return;', 'if (show.trip) {',
    'const m = MOODS.find((x) => x.id === cur?.mood && cur?.tripId === show.trip) ?? (mood?.trip === show.trip ? mood : moodFor(show.trip));',
    'mood = { ...m, trip: show.trip };', 'pay = p ? { ...p, poorLine: MOODS.find((x) => x.id === p.mood)?.poor } : null;',
    'const dt = Math.min(.1, Math.max(0, (now - last) / 1000));', "if (g.mode !== 'intro') {", 'if (tripId && tripId !== show.trip) { mood = null; pay = null; }',
    "readSticky(show.stage === 'ride' || show.stage === 'hop-out' || show.stage === 'paid' || show.stage === 'hop-in');",
    'const r = stepShow(show, { tripId, phase: g.fare?.phase ?? null, rider: g.rider ?? null, mood: show.trip && mood ? mood : (tripId ? moodFor(tripId) : null),',
    'pay: pay && pay.tripId === show.trip ? pay : null, target: Boolean(g.target) }, dt);', 'show = r.show;', 'if (show.trip && !mood) readSticky(true);',
    'for (const c of r.cues) cue(c);'], 'lively-fares/index.js');
  const dollars = 'const dollars = (cents) => \'$\' + (cents / 100).toFixed(2);';
  inOrder(lively, [dollars], 'lively-fares/index.js (dollars)');
  inOrder(run, [dollars], 'fare-run.mjs (dollars)');
  // -- the numbers fare-run.mjs names, each as the line it copies has it
  const number = (text, re) => Number(text.match(re)?.[1]);
  assert.equal(FARE_RUN.askEvery, number(sticky, /seen\.askAt > (\d+)\) askRider\(\)/));
  assert.equal(FARE_RUN.nextS, number(sticky, /const NEXT_S = (\d+), NEXT_EVERY_MS/));
  assert.equal(FARE_RUN.nextEveryMs, number(sticky, /NEXT_EVERY_MS = (\d+);/));
  assert.equal(FARE_RUN.restMs, Number(sticky.match(/const REST_MS = ([\d_]+);/)?.[1].replace(/_/g, '')));
  assert.equal(FARE_RUN.moodMs, number(sticky, /moodUntil = now \+ (\d+);/));
  assert.equal(FARE_RUN.noteMs, number(sticky, /export const FINISH_NOTE_MS = (\d+);/));
  assert.equal(FARE_RUN.cleanStop, number(sticky, /style\.sinceHit > (\d+)\) events\.push/));
  assert.equal(FARE_RUN.moveNote, number(sticky, /until: now \+ (\d+) \};/));
  assert.equal(FARE_RUN.near, number(sticky, /Math\.abs\(c\.x - g\.car\.x\) > (\d+)/));
  assert.equal(FARE_RUN.car.hl, number(sticky, /halfLength \?\? ([\d.]+)/));
  assert.equal(FARE_RUN.car.hw, number(sticky, /halfWidth \?\? ([\d.]+)/));
  assert.equal(FARE_RUN.readEvery, number(lively, /now - stickyAt < (\d+)\) return/));
  assert.equal(FARE_RUN.frameMax, number(sticky, /Math\.min\(([\d.]+), Math\.max\(0, \(now - last\) \/ 1000\)\)/));
  assert.equal(FARE_RUN.frameMax, number(lively, /Math\.min\(([\d.]+), Math\.max\(0, \(now - last\) \/ 1000\)\)/));
  assert.equal(FARE_RUN.tip, number(lively, /flash\(tip, ([\d.]+)\)/));
  assert.equal(FARE_RUN.rating, number(lively, /flash\(rating, ([\d.]+)\)/));
  assert.equal(FARE_RUN.parting, number(lively, /'Passenger', c\.text, ([\d.]+)\)/));
  assert.equal(FARE_RUN.next, number(lively, /flash\(nextTag, ([\d.]+)\)/));
  assert.equal(FARE_RUN.bills.tip, number(lively, /bills\(\(c\.tip \?\? c\.cents\) > 0 \? (\d+) :/));
  assert.equal(FARE_RUN.bills.plain, number(lively, /bills\(\(c\.tip \?\? c\.cents\) > 0 \? \d+ : (\d+)\)/));
  assert.equal(FARE_RUN.flourish, number(lively, /animation:lively-glow ([\d.]+)s/));
  assert.equal(FARE_RUN.unpaid, lively.match(/say\(mood\?\.name \?\? '(\w+)', c\.text/)?.[1]);
  // -- the words fare-run.mjs names, as the pinned lines above write them
  const W = FARE_RUN_WORDS;
  assert.deepEqual([W.lost, W.times, W.fare, W.fares, W.total, W.newBest, W.best, W.between], [' · combo lost', ' · ×', ' fare · ', ' fares · ', 'Shift total ', 'New best!', 'Best ', '  ·  ']);
  assert.deepEqual([W.noteFare, W.noteFares, W.noteBest, W.noteBestOf, W.noteKicker], [' fare', ' fares', ' · New best!', ' · best ', 'Shift']);
  assert.deepEqual([W.tip, W.paid, W.next], ['Tip · total ', 'Fare paid', 'Next fare']);
  // -- the core: the run stepped after the tick, the guided cab asking for nothing once the card is up or the park ride is booked, the trip meter hidden
  inOrder(core, ['const ask = guided && !parkBooked && run?.state() !== FARE_RUN_STATES.over;', 'let found = shift.dispatchTick(car, tick + 1, ask);',
    'if (guided && !ask && !shift.target() && !shift.lettingRiderOut()) found = false;'], 'drive-core.mjs (the dispatch)');
  inOrder(core, ['return run?.state() === FARE_RUN_STATES.on ? { ...text, meter: null } : text;'], 'drive-core.mjs (the trip meter)');
  // -- the app: the drive goes on past a shift's end; its words on the dashboard and over the bonnet, its card, its note
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift'), panels = read('visionos/FogCityVision/Sources/Panels.swift');
  assert.ok(!loop.includes('runOver('), 'DriveLoop.swift: no brake at the card, no end at it');
  inOrder(loop, ['if frame.finished && abs(frame.speed) < 0.5 && !shiftBusy(frame) {', 'let card = core.endFareRun()', 'events += core.takeEvents()',
    'shiftSummary = summary(frame, run: card)'], 'DriveLoop.swift (the end)');
  inOrder(loop, ['if core.shift != nil, let run = core.fareRunText(), !run.isEmpty { hud.fareRun = run }', 'if frame.fareRun == .over { hud.shiftCard = core.fareRunResult() }'], 'DriveLoop.swift (the words)');
  inOrder(panels, ['FareStatus(fare: fare, run: model.hud.fareRun?.panel, bumps: model.hud.bumps, drawings: model.bumpDrawings, fly: model.hud.bumpFly)', 'FareRunPanel(panel: run)',
    'BumpBox(box: bumps, drawings: drawings, fly: fly)', 'struct FareRunPanel: View {', 'struct ShiftCardView: View {', 'struct LivelyFare: View {', 'ShiftNoteView(note: note)',
    'ShiftCardView(card: card, again: { model.send(.shiftAgain) },', 'LivelyFare(run: run)'], 'Panels.swift');
  assert.deepEqual(missed, [], 'lines of the game that have moved');
});

test('the race\'s smoke, rubber, sparks and flames are still made as race/fx.js and race/index.js make them', () => {
  const fx = read('waterfront/race/fx.js'), race = read('waterfront/race/index.js');
  const mirror = read('visionos/core/race-fx.mjs'), session = read('visionos/core/race-session.mjs'), core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- fx.js: what it keeps, and its update's smoke, marks, sparks and flames (copied line for line into core/race-fx.mjs)
  const made = ['const K = FX.sparks', 'createSmoke(11)', 'createSkids()',
    'let seconds = 0, rng = 11, lastContact = 0', 'const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };'];
  const sparks = ['function sparksFrom(car, hit) {', 'const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;',
    'const side = hit.side || 1, v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);', 'const n = Math.min(K.perHit, Math.round(8 + hit.speed * 2.5));',
    'const hx = hit.x !== undefined ? hit.x : side * .95, hz = hit.x !== undefined ? -hit.z : 0;',
    'const len = Math.hypot(hx, hz) || 1, ox = (rx * hx + fx * hz) / len, oz = (rz * hx + fz * hz) / len;',
    'for (let i = 0; i < n; i++) {', 'const along = hz + (rand() - .5) * 1.1;', 'const x = car.x + fx * along + rx * hx, z = car.z + fz * along + rz * hx;',
    'const s = K.speed * (.4 + rand()), back = -(.3 + rand() * .5);', 'if (sparkList.length >= K.count) sparkList.shift();',
    'sparkList.push({ x, y: (car.y ?? 0) + .25 + rand() * .3, z, floor: (car.y ?? 0) + .02, vx: fx * (v * .5 + back * s) + ox * s * .5, vz: fz * (v * .5 + back * s) + oz * s * .5, vy: 1 + rand() * 3, age: 0, life: K.life * (.6 + rand() * .8) });'];
  // (the first hard push of a burst: its sparks drawn by the page, made here so the generator runs on as the game's)
  const ignite = ['const fx0 = Math.sin(car.heading), fz0 = -Math.cos(car.heading), y = (car.y ?? 0) + .45;', 'for (const side of [-1, 1]) {',
    'const x = car.x - fx0 * 2.4 - fz0 * .42 * side, z = car.z - fz0 * 2.4 + fx0 * .42 * side;', 'for (let i = 0; i < U.sparks; i++) {',
    'if (burstList.length >= U.pool) burstList.shift();', 'const back = 5 + rand() * 13, out = (rand() - .5) * 5, hot = rand();',
    'burstList.push({ x, y, z, vx: carVel.x * U.carry - fx0 * back - fz0 * out, vy: .4 + rand() * 3, vz: carVel.z * U.carry - fz0 * back + fx0 * out, age: 0, life: U.life * (.6 + rand() * .6),',
    'r: hot > .6 ? 1 : .5, g: hot > .6 ? .75 : .85, b: hot > .6 ? .35 : 1 });'];
  const marks = ['layMarks(skids, key, car, { drifting: Boolean(drifting) && car.x !== undefined, level, wet, now: seconds, ground, surface })'];
  const flicker = ['const flicker = .8 + .35 * Math.sin(seconds * 47 + pose.x) * Math.sin(seconds * 31) + .15 * Math.sin(seconds * 91);'];
  const tyres = ['function tyres(key, pose, drifting, loose, wet, dt, level = 0, burn = 0) {', 'if (!drifting && !loose && !(burn > 0) && wet < .2) { stopTyres(smokeSim, key); return; }',
    'emitTyres(smokeSim, key, pose, { smoking: drifting || loose || burn > 0, loose, wet, ground, puddleAt, dt, level, burn });',
    'const burnOf = (s, pose) => (s.burn > 0 && pose && Math.hypot(pose.speed ?? 0, pose.lateral ?? 0) < (s.burnTop ?? 14) ? s.burn : 0);'];
  const update = ['seconds += dt;', 'const car = s.car;', 'const wet = s.wet ?? 0;',
    "const playerDrift = car && s.drift?.phase === 'drift' && Math.hypot(car.speed ?? 0, car.lateral ?? 0) > 8;",
    'if (car) {', 'const lvl = s.drift?.level ?? 0;',
    'const freeSlide = !s.racing && FULL && Math.abs(car.speed ?? 0) > 11 ? Math.min(1, Math.max(0, (Math.abs(car.lateral ?? 0) - 1.6) / 2.6)) : 0;',
    "const onSoft = FULL && [2, 3].every((i) => (s.tires?.[i]?.surface ?? 'pavement') !== 'pavement');",
    "tyres('player', car, !onSoft && (playerDrift || freeSlide > 0), false, wet, dt, lvl, onSoft ? 0 : Math.max(burnOf(s, car), freeSlide));", "marksFrom('player', car, playerDrift || burnOf(s, car) > .3, dt, lvl, wet);",
    'if (s.hit && (s.racing || FULL) && s.hit.speed > 1.2 && seconds - lastContact > .05) { sparksFrom(car, s.hit); lastContact = seconds; }',
    "const dax = s.dax, daxDrift = dax && s.daxDrift?.phase === 'drift' && Math.hypot(dax.speed ?? 0, dax.lateral ?? 0) > 8;",
    "tyres('dax', dax, daxDrift, Boolean(s.daxLoose), wet, dt, s.daxDrift?.level ?? 0, burnOf(s, dax));", "marksFrom('dax', dax, daxDrift || s.daxLoose || burnOf(s, dax) > .3, dt, s.daxDrift?.level ?? 0, wet);",
    "} else marksFrom('dax', {}, false, dt);", 'for (const o of s.others ?? []) {', "const p0 = o.pose, ov = Math.hypot(p0.speed ?? 0, p0.lateral ?? 0), od = o.drift?.phase === 'drift' && ov > 8;",
    'const far = camera ? Math.hypot(p0.x - camera.position.x, p0.z - camera.position.z) > FX.smokeFar : false;',
    'if (far) stopTyres(smokeSim, o.key); else tyres(o.key, p0, od, Boolean(o.loose), wet, dt, o.drift?.level ?? 0, burnOf(s, p0));',
    'marksFrom(o.key, p0, od || o.loose || burnOf(s, p0) > .3, dt, o.drift?.level ?? 0, wet);', 'stepSmoke(smokeSim, dt);',
    'for (let i = sparkList.length - 1; i >= 0; i--) { const k = sparkList[i]; k.age += dt; if (k.age >= k.life) sparkList.splice(i, 1); }',
    'k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt; k.vy -= 9.8 * dt;', 'if (k.road) k.floor = ground(k.x, k.z) + k.road;',
    'if (k.y < k.floor && (k.road || k.vy < 0)) { k.y = k.floor; k.vy = Math.abs(k.vy) * .35; k.vx *= .7; k.vz *= .7; }',
    'lit = s.boost > 1;', 'const gdt = Math.min(dt, G.step);',
    'for (let i = burstList.length - 1; i >= 0; i--) { const k = burstList[i]; k.age += gdt; if (k.age >= k.life) burstList.splice(i, 1); }'];
  for (const [text, what] of [[fx, 'race/fx.js'], [mirror, 'core/race-fx.mjs']]) {
    inOrder(text, made, `${what} (what it keeps)`);
    inOrder(text, sparks, `${what} (sparks)`);
    inOrder(text, marks, `${what} (marks)`);
    inOrder(text, flicker, `${what} (the flames' flicker)`);
    inOrder(text, tyres, `${what} (tyres)`);
    inOrder(text, update, `${what} (update)`);
    inOrder(text, ignite, `${what} (ignite)`);
  }
  // (the mirror's own: the page's FULL quality, the car's way as update's carVel, the first push lit; fx.js's bits are not carried)
  inOrder(fx, ["const FULL = pageQuality.level !== 'low';", 'const K = FX.sparks;', 'const G = FX.grab, flashTex = glowTexture();', 'const U = FX.burst, burstList = [], PER = U.trails + 1;',
    'if (car) { const v = car.speed ?? 0; carVel.set(Math.sin(car.heading ?? 0) * v, 0, -Math.cos(car.heading ?? 0) * v); }',
    'const own = thrownOver ? null : car;', 'if (own && s.boost > 1 && !lit) ignite(own);', 'lit = s.boost > 1;', 'placeFlame(flames.player, own, s.boost);'], 'race/fx.js (FULL, the burst)');
  inOrder(mirror, ['const FULL = true;', 'const velocityOf = (car) => { const v = car.speed ?? 0; return { x: Math.sin(car.heading ?? 0) * v, z: -Math.cos(car.heading ?? 0) * v }; };',
    'const K = FX.sparks, U = FX.burst, G = FX.grab;', 'const own = car;', 'if (own && s.boost > 1 && !lit) ignite(own, velocityOf(own));', 'lit = s.boost > 1;',
    "placeFlame('player', own, s.boost);"], 'core/race-fx.mjs (FULL, the burst)');
  inOrder(fx, ["import { pageQuality } from '../load-time/quality.js';"], 'race/fx.js (the page quality)');
  // (the game's flames: shown while the burst fires, placed and turned with the car, each part by the flicker; the streak a spark draws)
  inOrder(fx, ["const flames = { player: flameGroup('#5ad1ff'), dax: flameGroup('#ff5fb4') };", 'g.visible = Boolean(on && pose);', 'g.position.set(pose.x, pose.y, pose.z);', 'g.rotation.set(0, -pose.heading, 0);',
    'if (c.userData.spill) c.material.opacity = (on > 1 ? .6 : .36) * (.8 + .25 * flicker);', 'else if (!c.isSprite) c.scale.set(on > 1 ? 1.45 : 1.1, on > 1 ? 1.45 : 1.1, (on > 1 ? 1.9 : 1.2) * (.9 + .15 * flicker));',
    'else c.scale.setScalar((on > 1 ? 1.8 : 1.05) * (.85 + .3 * flicker));', "placeFlame(flames.player, own, s.boost);", "placeFlame(flames.dax, s.dax, s.daxBoost);"], 'race/fx.js (the flames)');
  inOrder(fx, ['const sp = Math.hypot(k.vx, k.vy, k.vz), len = Math.min(.55, .05 + sp * .035), life = 1 - k.age / k.life;', 'p.set(k.x, k.y, k.z);',
    'dir.set(k.vx, k.vy, k.vz).normalize();', 'face.copy(camera ? camera.position : up).sub(p); wide.crossVectors(dir, face).normalize(); face.crossVectors(wide, dir);',
    'm.makeBasis(wide, dir, face).scale(sc.set((.008 * life + .006) * (k.wide ?? 1), len, 1)).setPosition(p);',
    'sparks.setColorAt(n, colour.setRGB(1, .55 + .4 * life, .2 + .5 * life));'], 'race/fx.js (a spark drawn)');
  // (fx.js has no reset and no other writer of the rng: the bottle's flash, pickup(), is only called from a trailer's test hook)
  assert.equal([...race.matchAll(/\bfx\.pickup\(/g)].length, 1, 'race/index.js calls fx.pickup elsewhere');
  inOrder(race, ['if (nosFlash', 'fx.pickup('], 'race/index.js (the bottle flash, a test hook)');
  // -- race/index.js: the hit taken at the tick's start, handed to the frame's fx.update within two ticks, and what that update is handed
  const hitLines = ['const freshHit = car.hits !== prevCar?.hits, sliding = Math.hypot(car.speed, car.lateral ?? 0);',
    'const sparking = freshHit ? car.impactSpeed ?? 0 : sliding > 3 ? Math.min(car.impactSpeed ?? 0, sliding * .3) : 0;'];
  inOrder(race, [...hitLines, "if (!walker && car.sinceContact === 0 && sparking > 1) lastHit = { side: Math.sign(prevLateral) || Math.sign(car.yawRate ?? 0) || 1, speed: sparking, ...hitBetween(prevCar, car), tick: state.tick };",
    'prevLateral = car.lateral ?? 0;', 'prevCar = walker ? null : car;'], 'race/index.js (tick)');
  inOrder(race, ['const FX_CARS = handheld ? 5 : 8;', 'function nearestTo(poses, viewer) {', 'const on = poses.filter((o) => !o.placed);', 'if (on.length <= FX_CARS || !viewer) return on;',
    'const far = (o) => (o.pose.x - viewer.x) ** 2 + (o.pose.z - viewer.z) ** 2;', 'return on.sort((a, b) => far(a) - far(b)).slice(0, FX_CARS);',
    'const fieldPoses = (staged ? staged.others : dax || afterField ? others : []).map((it) => ({ key: it.key, entry: it.entry, pose: daxPoseAt(it.d, alpha),', 'drift: it.d.rc.drift, loose: Boolean(it.d.loose), placed: loose.has(it.key) }));',
    'const b = shownBoost(meterNow()), driven = tuneOn || streetOn;', 'const hit = lastHit && state.tick - lastHit.tick <= 2 ? lastHit : null;', 'if (hit) lastHit = null;',
    'fx.update(dt, { racing: tuneOn, driven, car: rendered ?? viewer, drift: driftNow(), boost: firing(b) ? (b.fresh && b.t < BOOST.punchSeconds ? 2 : 1) : 0,',
    'dax: pose && (view || inTaxi) ? pose : null, daxBoost: !pinned && dax && !dax.susp?.tumble && firing(dax.rc.boost) ? 1 : 0, daxDrift: pinned ? null : dax?.rc.drift ?? null, daxLoose: !pinned && Boolean(dax?.loose),',
    'others: nearestTo(fieldPoses, viewer).map((o) => ({ key: o.key, pose: o.pose, drift: o.drift, loose: o.loose })),', 'wet, tires: rendered ? tires : null, hit: rendered ? hit : null });'], 'race/index.js (frame)');
  inOrder(race, ['const driftNow = () => (streetOn && !tuneOn ? streetDrift : car3.drift);'], 'race/index.js (the drift a race hands)');
  inOrder(race, ['const fx = createRaceFx(scene, camera, ground, { surface: body?.surface ?? null, roads, puddleAt });'], 'race/index.js (made)');
  inOrder(read('waterfront/main.js'), ['surface: (x, z) => surface.kind(x, z),'], 'main.js (the race body\'s surface)');
  // -- the mirror's input, the session's hit and the core's tick
  inOrder(mirror, ["const it = rivals.find((r) => r.key === 'race:dax') ?? null, dax = it ? it.d : null;",
    'const fieldPoses = (dax ? rivals.filter((r) => r !== it) : []).map((r) => ({ key: r.key, pose: daxPoseAt(r.d, 1), drift: r.d.rc.drift, loose: Boolean(r.d.loose), placed: false }));',
    'racing, car, drift: raceCar.drift, boost: firing(b) ? (b.fresh && b.t < BOOST.punchSeconds ? 2 : 1) : 0,',
    'dax: dax ? daxPoseAt(dax, 1) : null, daxBoost: dax && !dax.susp?.tumble && firing(dax.rc.boost) ? 1 : 0, daxDrift: dax?.rc.drift ?? null, daxLoose: Boolean(dax?.loose),',
    'others: nearestTo(fieldPoses, car).map((o) => ({ key: o.key, pose: o.pose, drift: o.drift, loose: o.loose })),', 'wet: 0, tires: null, hit: car ? hit : null,',
    'export const FX_CARS = 8;', 'function nearestTo(poses, viewer) {', 'const on = poses.filter((o) => !o.placed);', 'if (on.length <= FX_CARS || !viewer) return on;',
    'const far = (o) => (o.pose.x - viewer.x) ** 2 + (o.pose.z - viewer.z) ** 2;', 'return on.sort((a, b) => far(a) - far(b)).slice(0, FX_CARS);'], 'core/race-fx.mjs (the input)');
  inOrder(session, ["import { hitBetween } from '../../waterfront/car-finish/scuffs.mjs';", ...hitLines,
    "if (car.sinceContact === 0 && sparking > 1) lastHit = { side: Math.sign(prevLateral) || Math.sign(car.yawRate ?? 0) || 1, speed: sparking, ...hitBetween(prevCar, car), tick: state.tick };",
    'prevLateral = car.lateral ?? 0;', 'prevCar = car;', 'const hit = lastHit && state.tick - lastHit.tick <= 2 ? lastHit : null;', 'if (hit) lastHit = null;', 'return raceFxInput(car, rc, rivals, hit, tuneOn);'], 'race-session.mjs');
  inOrder(race, ["import { addScuff, followCar, hitBetween } from '../car-finish/scuffs.mjs';"], 'race/index.js (scuffs)');
  inOrder(core, ["raceFx = harness || options.raceFx === false ? null : createSliceRaceFx({ ground, surface: (x, z) => surface.kind(x, z) });",
    'if (putBack || crashReset(suspension) || near.dist > def.buffer * 0.7 || near.s > (near.end ?? def.to) - 20) recover(true);', 'if (race && raceFx) {',
    'const input = race.fxInput(car), view = { position: { x: car.x, z: car.z } };', 'raceFx.update(DT, input, view);'], 'drive-core.mjs');
  assert.deepEqual(missed, [], 'lines of the game that have moved');
});

test('Bay FM\'s host is still made, updated, held and cut short as grid.js, main.js and race/index.js have it', () => {
  // (visionos/tests/bay-fm.spec-node.mjs runs radio.js itself beside the core: these are the lines around it)
  const grid = read('waterfront/menu-starts/grid.js');
  assert.ok(grid.includes('const voiceBudget = createVoiceBudget({ clock: () => audioContext.currentTime });'), 'one voice budget on the audio clock');
  assert.ok(grid.includes("const radio = createCabRadio(audioContext, bus, showRadio, line => {"), 'the radio made with captions from its lines');
  assert.ok(grid.includes("if (line) caption.replaceChildren(Object.assign(document.createElement('small'), {textContent: line.place ? 'BAY FM · '+line.place.toUpperCase() : 'BAY FM'}), line.text);"), 'the caption: the place, then the line');
  assert.ok(grid.includes("}, () => isMuted(), voiceBudget, { musicByDefault: opening, startMuted: params.get('mute') === '1' });"), 'muted sound silences the host');
  assert.ok(main.includes("if (mode !== 'intro' && !race.launching() && !lineOnAir && (audioContext?.currentTime ?? 0) - lineEndedAt > 8) radio?.update({x:car.x, z:car.z, driving:mode !== 'flight' && !walking.player && !missionOn, weather});"), 'updated every frame but at a race\'s start and while another voice has the air');
  // (that other voice: Dax's story lines or a rocket's call, which the headset does not speak; and missions, which it does not have)
  assert.ok(main.includes('const line = streetAudio.speaking() || Boolean(gunplay?.calling), now = audioContext.currentTime;'), 'the other voices that hold the host');
  assert.ok(read('waterfront/street-audio.js').includes('speaking: gameVoices.speaking,'), 'speaking: the game voices (story-voices/player.mjs voiceLine)');
  assert.ok(main.includes('if (muted) { radio?.cancelBreak(); streetAudio?.silenceSpeech(); }'), 'the sound muted cuts the line on air');
  const race = read('waterfront/race/index.js');
  const launching = "launching: () => Boolean(course.opening) && ((state.phase === 'grid' && state.staged) || state.phase === 'countdown' || (state.phase === 'racing' && state.tick - state.startTick < HZ * 7)),";
  assert.ok(race.includes(launching), 'a race\'s start: staged on the grid, the countdown and seven seconds after Go');
  const session = readFileSync(new URL('../core/race-session.mjs', import.meta.url), 'utf8');
  assert.ok(session.includes(launching), 'the core\'s race says the same');
  const radio = read('waterfront/radio.js');
  assert.ok(radio.includes('gain.gain.value = MUSIC_LEVEL;') && radio.includes("import { MUSIC_LEVEL, LINE_DUCK } from './mix.mjs';"), 'the music\'s level (core/bay-fm.mjs BAY_FM.musicLevel)');
  assert.ok(readFileSync(new URL('../core/bay-fm.mjs', import.meta.url), 'utf8').includes("import { MUSIC_LEVEL } from '../../waterfront/mix.mjs';"), 'the core takes the same level');
  // (each song at its trim, the list's third element: export-slice.mjs audioIds reads it into the playlist's level, DriveAudio songTrim plays it)
  assert.equal(radio.split('trim.gain.value = broadcasts[index][2] ?? 1;').length - 1, 2, 'a song\'s trim, set as it starts and at each change of song');
  assert.ok(radio.includes('gain.connect(step).connect(trim).connect(bus);'), 'the trim after the music\'s gain and its step back');
  // (the host reads the music's player through a function, as radio.js hands it over: the core's stand-in player)
  assert.ok(radio.includes('const host = createRadioHost(context, bus, gain, () => player, guide,'), 'radio.js hands the host its player as a function');
  assert.ok(readFileSync(new URL('../core/bay-fm.mjs', import.meta.url), 'utf8').includes('const host = createRadioHost(context, {}, gain, () => player, guide,'), 'and so does the core');
  // (a new game's first song: the game's own pick, bridge.mjs firstSong, kept under its key by the app)
  assert.ok(radio.includes("let index = firstSong(broadcasts.map(([title]) => title)), hostOn = remembered('bayFmVoice', true), blocked = false;"), 'the first song is firstSong over the list\'s titles');
  const first = read('waterfront/bay-fm/first-song.mjs');
  assert.ok(first.includes("const KEY = 'bayFmFirstSong';") && first.includes('export function firstSong(titles, { random = Math.random, storage } = {}) {'), 'first-song.mjs: its key and its random number and store');
  assert.ok(readFileSync(new URL('../FogCityVision/Sources/AppModel.swift', import.meta.url), 'utf8').includes('static let firstSong = "bayFmFirstSong"'), 'the app keeps it under the same key');
  assert.ok(radio.includes("try { generalCursor = Number(globalThis.localStorage.getItem('bayFmGuideCursor')) || 0; } catch { /* Storage is optional. */ }"), 'the general rotation read from the device');
  assert.ok(radio.includes('    () => hostOn && voicesOn() && !blocked && !isMuted() && !document.hidden && !budget?.onFoot,'), 'when the host may speak');
  assert.ok(radio.includes('onVoicesChange((on) => { if (!on) host.cancel(true); });'), 'the voices turned off end the host\'s break');
  // (the game's voices switch: its key, its default and its label, which the app keeps and shows; the core's host asks it as radio.js does)
  const voicesSwitch = read('waterfront/voices/switch.mjs'), app = readFileSync(new URL('../FogCityVision/Sources/AppModel.swift', import.meta.url), 'utf8');
  assert.ok(voicesSwitch.includes("export const VOICES_KEY = 'fogcity.voices.v1';") && voicesSwitch.includes("try { on = storage?.getItem(VOICES_KEY) !== 'off'; } catch { on = true; }")
    && voicesSwitch.includes("export const voicesLabel = (on) => (on ? 'Voices on' : 'Voices off');"), 'voices/switch.mjs');
  assert.ok(app.includes('static let voices = "fogcity.voices.v1"') && app.includes('voices = d.string(forKey: Keys.voices) != "off"') && app.includes('d.set(voices ? "on" : "off", forKey: Keys.voices)'), 'the app keeps the switch as the game does');
  assert.ok(readFileSync(new URL('../FogCityVision/Sources/LauncherView.swift', import.meta.url), 'utf8').includes('Toggle(model.voices ? "Voices on" : "Voices off", isOn: $model.voices)'), 'and shows it with the game\'s label');
  const bay = readFileSync(new URL('../core/bay-fm.mjs', import.meta.url), 'utf8');
  assert.ok(bay.includes('() => hostOn && voices && !blocked && !isMuted() && !hidden && !budget?.onFoot,') && bay.includes('if (voices && !speaking) host.cancel(true);'), 'the core\'s host asks the switch');
  assert.ok(radio.includes("if (document.hidden) { host.cancel(); player.pause(); } else play();"), 'the page hidden cuts the line');
});

test('the car\'s own sound is still made, fed, ducked and lowered under the radio as main.js, radio.js and car-sound.mjs have it', () => {
  // (core/car-voice.mjs runs car-sound.mjs on a stand-in graph, fed as main.js feeds it; the kit's CarLoopMixer plays the
  // loops as sound-bank.mjs rollingEffect plays them; visionos/tests/car-voice.spec-node.mjs checks what it asks of them)
  const core = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  const bayFm = readFileSync(new URL('../core/bay-fm.mjs', import.meta.url), 'utf8');
  const voice = readFileSync(new URL('../core/car-voice.mjs', import.meta.url), 'utf8');
  assert.ok(main.includes('carSound = createCarSound(audioContext, bus, { radioAudible: radio.audible });'), 'made on the game\'s bus, lowered while the radio is heard');
  assert.ok(voice.includes("const sound = createCarSound(context, output, { wanted: null, radioAudible: () => Boolean(radioAudible()) });"), 'and so in the core');
  assert.ok(main.includes('carSound?.duck(line || radio.onAir());'), 'stepped back under a voice on air');
  assert.ok(main.includes("const silent = mode === 'flight' || walking.player || riding?.tram || racePaused || trainer.onBike();"), 'silent: off the cab or paused');
  assert.ok(main.includes('carSound?.frame(silent ? null : engine, tireSound, car.grounded, wheelSpray);'), 'fed the engine, the tyres\' slide, the ground and the spray each frame');
  assert.ok(core.includes('const heard = { tire: tireSound, grounded: car.grounded, spray: wheelSpray, duck: Boolean(bayFm?.onAir()) };')
    && core.includes('carVoice.frame(dt, silent ? null : engine, heard);'), 'the core feeds it the same');
  for (const line of ['tireSound = Math.max(...tires.map((t) => t.sound));', 'for (const tire of tires) wheelSpray = Math.max(wheelSpray, tire.spray);']) {
    assert.ok(main.includes(line) && core.includes(line), `the tyres' sound and spray: ${line}`);
  }
  assert.equal(main.split('tireSound = wheelSpray = 0;').length - 1, 2, 'cleared as the cab is put back (recoverCab and reset: the core\'s place())');
  const radio = read('waterfront/radio.js');
  assert.ok(radio.includes('const songGap = createSongGap(() => performance.now() / 1000);') && bayFm.includes('const songGap = createSongGap(() => wall / 1000);'), 'the song gap on the page\'s clock');
  assert.ok(radio.includes('const audible = () => songGap.heard({ on: enabled && !held, playing: playing && !player.paused, blocked }) || host.audible();'), 'the radio heard: music, a song on its way, or the host');
  assert.ok(bayFm.includes('audible: () => songGap.heard({ on: enabled && !held, playing: !player.paused, blocked }) || host.audible(),'), 'the core\'s radio says the same');
  assert.ok(radio.includes('return { duck, dip, onAir: host.onAir, hold, next, toggle, toggleHost, status, setHost, update: host.update, cancelBreak: host.cancel, audible };'), 'onAir is the host\'s');
  assert.ok(read('waterfront/radio-host.mjs').includes('return { update, cancel, status, setHost, onAir, audible: () => Boolean(voice || live) };'), 'the host heard while its voice plays');
  assert.ok(read('waterfront/menu-starts/grid.js').includes('pause() { audio?.radio.hold(true); },'), 'the pause holds the radio (the core\'s `held`)');
  assert.ok(radio.includes('    songGap.restart();'), 'a new song gets the whole gap');
  // (the loops: which clips, into which gain; how rollingEffect starts, moves and stops one, as the kit's mixer plays them)
  const drive = read('waterfront/drive-sound.mjs'), carSound = read('waterfront/car-sound.mjs'), bankCode = read('waterfront/sound-bank.mjs');
  assert.ok(drive.includes("this.motor = rollingEffect(ctx, this.out, 'motor');") && drive.includes("this.road = rollingEffect(ctx, this.out, 'asphalt');"), 'the drive\'s motor and road loops through its output');
  assert.ok(carSound.includes("const spray = rollingEffect(ctx, bus, 'spray');") && carSound.includes("const boost = rollingEffect(ctx, bus, 'pressure');"), 'the spray and the NOS straight into the bus');
  for (const line of ['src.loop = true;', 'src.playbackRate.value = rate;', 'level.gain.value = 0;', "voice.level.gain.setTargetAtTime(0, t, .025);", 'voice.src.stop(t + .15);',
    'voice.level.gain.setTargetAtTime(gain, t, .045);', 'voice.src.playbackRate.setTargetAtTime(rate, t, .08);', 'if (!(gain > .0001)) {']) {
    assert.ok(bankCode.includes(line), `sound-bank.mjs rollingEffect: ${line}`);
  }
  const mixer = readFileSync(new URL('../FogCityDriveKit/Sources/FogCityDriveKit/CarVoice.swift', import.meta.url), 'utf8');
  assert.ok(mixer.includes('public static let stopAfter = 0.15'), 'the kit stops a faded loop .15 s on');
});

test('the NOS\'s own sound is still made, fed and dipping the radio as main.js, race/index.js, radio.js and nos-sound.mjs have it', () => {
  // (core/nos-voice.mjs runs nos-sound.mjs on a stand-in graph, fed race/index.js nos() as main.js feeds it; the kit's
  // NosMixer plays its sounds, which tools/capture-nos-sound.mjs renders with it; visionos/tests/nos-voice.spec-node.mjs checks them)
  const core = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  const bayFm = readFileSync(new URL('../core/bay-fm.mjs', import.meta.url), 'utf8');
  const voice = readFileSync(new URL('../core/nos-voice.mjs', import.meta.url), 'utf8');
  const raceSession = readFileSync(new URL('../core/race-session.mjs', import.meta.url), 'utf8');
  assert.ok(main.includes('nosSound = createNosSound({ ctx: audioContext, bus, audible: () => !muted, onBang: (size) => radio.dip(.55 * size) });'), 'made on the game\'s bus, its bang dipping the radio');
  assert.ok(core.includes('nosSound ??= createNosVoice({ onBang: (size) => bayFm?.dip(.55 * size) });'), 'and so in the core');
  assert.ok(voice.includes("const sound = createNosSound({ ctx: context, bus: node({ gain: param(1) }), audible: () => true, onBang: (size) => onBang(size) });"), 'the game\'s own module on the stand-in');
  assert.ok(main.includes('nosSound?.frame(silent ? null : race.nos());'), 'fed race.nos() each frame, nothing while silent');
  assert.ok(core.includes('const state = silent ? null : nosNow();') && core.includes('nosSound.frame(dt, state);'), 'the core feeds it the same');
  // (race/index.js nos(): which meter, the bursts of both, one count of dry presses)
  const race = read('waterfront/race/index.js');
  assert.ok(race.includes('nos() { const b = meterNow(); return { firing: firing(b), t: Math.max(0, b.t), fresh: b.fresh, bursts: car3.boost.bursts + street.bursts, empties, units: b.units }; },'), 'race/index.js nos()');
  assert.ok(race.includes('const meterNow = () => (streetOn && !tuneOn ? street : car3.boost);'), 'its meter: the street\'s by hand outside a race tune, else the race car\'s');
  assert.ok(race.includes('function dryPress() { empties++; boostHud.empty(); }'), 'one count of dry presses');
  assert.ok(race.includes("for (const e of r.events) if (e.type === 'empty') dryPress();") && race.includes("if (e.from === 'boost' && e.type === 'empty') dryPress();"), 'the street\'s and the race car\'s');
  assert.ok(core.includes('const b = streetBoost.on() && !inRace?.tuneOn ? street : inRace ?? { firing: false, t: 0, fresh: false, units: 0 };')
    && core.includes('return { firing: b.firing, t: b.t, fresh: b.fresh, bursts: (inRace?.bursts ?? 0) + street.bursts, empties: (inRace?.empties ?? 0) + street.empties, units: b.units };'), 'the core reads them so');
  assert.ok(raceSession.includes("if (e.from === 'boost' && e.type === 'empty') { empties++; events.push({ type: 'boost-empty' }); }"), 'the race session counts its dry presses');
  // (radio.js dip on the music's step, which the core keeps as 'step' calls; its duck under a street line never comes on the headset)
  const radio = read('waterfront/radio.js');
  for (const line of ['  let stepped = false;', '  function dip(depth = .5, seconds = .22) {', '    if (stepped) return;', '    const at = context.currentTime;', '    step.gain.cancelScheduledValues(at);',
    '    step.gain.setTargetAtTime(1 - depth, at, .015);', '    step.gain.setTargetAtTime(1, at + seconds, .22);', '  gain.connect(step).connect(trim).connect(bus);']) {
    assert.ok(radio.includes(line), `radio.js: ${line}`);
  }
  for (const line of ['    dip(depth = .5, seconds = .22) {', '      if (stepped) return;', '      const at = context.currentTime;', '      step.gain.cancelScheduledValues(at);',
    '      step.gain.setTargetAtTime(1 - depth, at, .015);', '      step.gain.setTargetAtTime(1, at + seconds, .22);']) {
    assert.ok(bayFm.includes(line), `core/bay-fm.mjs: ${line.trim()}`);
  }
  assert.ok(main.includes('radio.duck(line);') && main.includes('const line = streetAudio.speaking() || Boolean(gunplay?.calling), now = audioContext.currentTime;'), 'the duck is under a street line or a call, none of which speaks on the headset');
  // (how the jet starts and stops, as the kit's mixer plays it)
  const nos = read('waterfront/nos-sound.mjs');
  assert.ok(nos.includes('if (!jet) startJet(t + (state.fresh ? 0.05 : 0));'), 'a fresh burst\'s jet .05 s after its bang');
  assert.ok(nos.includes('level.gain.cancelScheduledValues(t); level.gain.setTargetAtTime(0, t, 0.05);') && nos.includes('for (const s of sources) s.stop(t + 0.35);'), 'the jet falls with .05 and stops .35 s on');
  const kit = readFileSync(new URL('../FogCityDriveKit/Sources/FogCityDriveKit/NosVoice.swift', import.meta.url), 'utf8');
  assert.ok(kit.includes('public static let fadeTau = 0.05') && kit.includes('public static let stopAfter = 0.35'), 'and so in the kit');
});

test("the road's asphalt scan is still laid, weighed and read as surface-textures.ts, city.js and street-detail.ts have it", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const surface = read('src/render/surface-textures.ts');
  // (capture-surface-scans.mjs makes the pictures as these lines read the scan, at the weight 1)
  for (const line of [
    'vec2 fcSurfaceUv = vFcWorld.xz / fcSurfaceRepeatM;',
    'float fcSurfaceWeight = smoothstep( 0.65, 0.95, fcSurfaceUp )',
    '* smoothstep( -0.2, 0.45, vFcWorld.y )',
    '${kind === "asphalt" ? `* ( 1.0 - smoothstep( 0.12, 0.20, fcSurfaceMax ) )',
    '* ( 1.0 - smoothstep( 0.23, 0.42, fcSurfaceChroma ) );` : `',
    'vec3 fcSurfaceRelative = clamp( textureGrad( fcSurfaceAlbedo, fcSurfaceUv, fcSurfaceGx, fcSurfaceGy ).rgb / fcSurfaceMean,',
    'vec3( 0.25 ), vec3( 2.0 ) );',
    'diffuseColor.rgb *= mix( vec3( 1.0 ), fcSurfaceRelative, fcSurfaceWeight * 0.85 );',
    'vec3 fcSurfaceN = textureGrad( fcSurfaceNormal, fcSurfaceUv, fcSurfaceGx, fcSurfaceGy ).xyz * 2.0 - 1.0;',
    'fcSurfaceN.xy *= fcSurfaceNormalStrength * fcSurfaceWeight * fcSurfaceFlip;',
    'normal = normalize( fcSurfaceT * fcSurfaceN.x + fcSurfaceB * fcSurfaceN.y',
    '+ normal * max( fcSurfaceN.z, 0.2 ) );',
    'vec3 fcSurfaceX = mat3( viewMatrix ) * vec3( 1.0, 0.0, 0.0 );',
    'fcSurfaceB *= dot( fcSurfaceB, mat3( viewMatrix ) * vec3( 0.0, 0.0, 1.0 ) ) < 0.0 ? -1.0 : 1.0;',
    'roughnessFactor = mix( roughnessFactor, clamp( fcSurfaceData.g, 0.54, 0.98 ), fcSurfaceWeight );',
    'metalnessFactor = mix( metalnessFactor, min( fcSurfaceData.b, 0.05 ), fcSurfaceWeight );',
    'float fcSurfaceAo = mix( 1.0, fcSurfaceData.r, fcSurfaceWeight * 0.4 );',
    'reflectedLight.indirectDiffuse *= fcSurfaceAo;',
    'reflectedLight.indirectSpecular *= fcSurfaceAo;',
    'const bitmap = await createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",',
    // (a phone asks for its own smaller size: the headset's captures take the desktop page's, `own` false)
    '...(own ? { resizeWidth: px, resizeQuality: "high" } : {}) });',
    'texture.flipY = false; // ImageBitmap was flipped exactly once while decoding.',
    'texture.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;',
    'const targets = kind === "asphalt" ? [materials.road, materials.roadUv, materials.freewayUv] : [materials.ground];',
  ]) assert.ok(surface.includes(line), `surface-textures.ts: ${line}`);
  // (the asphalt's slab flip is the concrete's alone)
  assert.ok(surface.includes('float fcSurfaceFlip = 1.0;\n  ${kind === "concrete" ? `{'), 'the asphalt is never turned over');
  const city = read('waterfront/city.js');
  assert.ok(city.includes("const tier = handheld ? 'low' : 'high', anisotropy = handheld ? 2 : 8;"), 'city.js: the desktop page takes the full scans');
  assert.ok(city.includes("const surfaces = loadSurfaceTextures(shared, bytes, { anisotropy, tier, maps: handheld ? handheldStreetMaps(query) : 'all', waitForMaps: waitForSurfaceMaps, onAsphaltAlbedo: crosswalkFinish.setScan });"), 'city.js lays the scans');
  assert.ok(surface.includes('const SCAN_PX = { high: { albedo: 1024, data: 1024 }'), 'the full scans are 1024 px a side');
  assert.ok((city.match(/setGpuMaterialsEnabled\(false\);/g) ?? []).length >= 2, 'city.js keeps the shaders that read the scans (not the node path)');
  assert.ok(read('src/render/street-detail.ts').includes('const patch = new THREE.Mesh(geometryFromMeshData(m.patch), this.opts.materials.road);'), "a junction's patch is the road's material");
  // (the app's road uvs are (x, -z) over the scan's metres, the frame capture-surface-scans.mjs turns the green for)
  const exporter = read('visionos/tools/export-scene.mjs');
  assert.ok(exporter.includes('uv: (v) => [m.pos[v * 3] / asphaltM, -m.pos[v * 3 + 2] / asphaltM]'), 'road ribbon uvs');
  assert.ok(exporter.includes('uv: (v) => [patch.pos[v * 3] / asphaltM, -patch.pos[v * 3 + 2] / asphaltM]'), 'junction patch uvs');
});

test("the pale ground's concrete scan and paving are still laid as materials.ts and surface-textures.ts have them", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const surface = read('src/render/surface-textures.ts'), materials = read('src/render/materials.ts');
  // (capture-surface-scans.mjs pavingPictures and groundShares)
  for (const line of [
    'vec2 fcSlab = vFcWorld.xz / vec2( 1.5, 2.0 );',
    'fcSlab.x += mod( floor( fcSlab.y ), 2.0 ) * 0.5;',
    'vec2 fcSlabOff = fract( sin( vec2( dot( fcSlabId, vec2( 127.1, 311.7 ) ), dot( fcSlabId, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453 );',
    'fcSurfaceFlip = fcSlabOff.x > 0.5 ? -1.0 : 1.0;',
    'fcSurfaceUv = fcSurfaceUv * fcSurfaceFlip + fcSlabOff * 7.0;',
    '* ( 1.0 - smoothstep( 0.27, 0.46, fcSurfaceChroma ) )',
    '* smoothstep( 0.10, 0.22, fcSurfaceMax );`}',
  ]) assert.ok(surface.includes(line), `surface-textures.ts: ${line}`);
  for (const line of [
    'float fcPaved = 1.0 - smoothstep( 0.035, 0.12, fcRange );',
    'diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.045, 1.005, 0.94 ), fcPaved );',
    'vec2 slab = fcP / vec2( 1.5, 2.0 );',
    'slab.x += mod( floor( slab.y ), 2.0 ) * 0.5;',
    'float joint = 1.0 - smoothstep( 0.002, 0.004 + sa.x, se.x ) * smoothstep( 0.002, 0.004 + sa.y, se.y );',
    'float slabTone = ( fcRand( floor( slab ) ) - 0.5 ) * 0.07;',
    'float fcSlabJoints = 1.0;',
    'diffuseColor.rgb *= 1.0 + fcPaved * slabVisible * fcSlabJoints * ( slabTone - joint * 0.12 ) + fcFine * 0.065 * fcFineVisible;',
    'fcRelief += fcPaved * slabVisible * ( fcFine * 0.0007 - fcSlabJoints * joint * 0.003 );',
    'float fcFine = fcN( fcP * 48.0 ) - 0.5;',
    'ground.onBeforeCompile = patchGrainShader(0.12, 0.16);',
    'p = fract( p * vec2( 123.34, 456.21 ) );',
    'p += dot( p, p + 45.32 );',
    'return fract( p.x * p.y );',
    'return normalize( abs( determinant ) * n - gradient );',
  ]) assert.ok(materials.includes(line), `materials.ts: ${line}`);
  // (the scan's normal goes in before the relief: the surface's install replaces the first `normal_fragment_maps`, ahead of the grain's relief line)
  assert.ok(materials.includes('.replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\\n  normal = fcReliefNormal( -vViewPosition, normal, fcRelief );")'));
  assert.ok(surface.includes('.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\\n${NORMAL}`)'));
  const exporter = read('visionos/tools/export-scene.mjs');
  assert.ok(exporter.includes('uv: (v) => [t.ground.pos[v * 3] / pavingM[0], -t.ground.pos[v * 3 + 2] / pavingM[1]]'), 'ground uvs over the paving window');
});

test("the sidewalks are still drawn in concrete.js's poured concrete, by roadside.js's finishes, as the exporter lays them", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const roadside = read('waterfront/roadside.js'), concrete = read('waterfront/harbor-grade/concrete.js'), curbs = read('waterfront/curbs.mjs');
  // (export-scene.mjs sidewalkLook and curbParts: one material over the deck colour, the strips' own
  // metres, the finish by street, the faces part 3; capture-surface-scans.mjs bakes concrete.js, whose
  // whole text its record hashes)
  for (const line of [
    "const stone = createConcreteMaterial({ name:'street-sidewalk-finishes',brick,concrete });",
    "const concrete = new T.TextureLoader().load(CITY_ASSET_ROOT+'textures/surfaces/concrete_albedo.webp');",
    'const finish=isHowardMedianPaving(segment) ? -4 :',
    'segment.width===MARINA_WALK_WIDTH ? -3 : sidewalkFinish(names.get(segment.edge),segment.a.x,segment.a.z);',
    'slab[vertex*2] = point.s ?? point.x*segment.dx/segment.len + point.z*segment.dz/segment.len;',
    'slab[vertex*2+1] = face >= 3 ? segment.width : 0;',
    'part[vertex] = face === 2 || face === 3 ? finish : 3;',
    'if (ferry.has(segment)) finishFerryCurb(positions, slab, part, vertex - 6);',
    "g.setAttribute('slab', new T.BufferAttribute(slab, 2));",
    'const mesh = new T.Mesh(g, stone);',
  ]) assert.ok(roadside.includes(line), `roadside.js: ${line}`);
  // (no colour attribute on the strips, and the material reads none: curbs.mjs CURB_COLORS are not drawn)
  assert.ok(!/setAttribute\('color'/.test(roadside.slice(roadside.indexOf('export function createCurbView'), roadside.indexOf('function radial'))), 'the curb view gives its strips no colours');
  assert.ok(!concrete.includes('vertexColors'), 'the poured concrete reads no vertex colours');
  for (const line of [
    "export const CONCRETE_SRGB = Object.freeze({ deck: '#b8ac9a', wall: '#a39d92' });",
    "const mat = new T.MeshStandardMaterial({ name, color: new T.Color(CONCRETE_SRGB.deck), roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });",
    'float SA = widePanels ? 3.65 : (isLot || isPaint ? 3.0 : 1.83), SB = widePanels ? 3.05 : (isLot || isPaint ? 3.0 : 2.44), B0 = isLot || isPaint ? 0.0 : 0.5;',
    'if (isEdge) tint *= 0.9;',
    'float mFlag = floor(vHgSlab.x/1.52 + .5);',
    'vec2 mUv = vHgSlab/3.4;',
    'float other = texture2D(uMarinaConcrete, vHgLocal.zx/6.8).g;',
    'normal = hgBump(-vViewPosition, normal, vec2(dFdx(hgHeight), dFdy(hgHeight)) * 2.0, faceDirection);',
    // (the grain on the slab's axes turned, lest it weave: capture-surface-scans.mjs GRAIN_TURN and its turned lattice)
    'vec2 grainP = mat2(0.79, 0.61, -0.61, 0.79) * slab;',
    'float grit = (hgNoise(grainP * 41.0) - 0.5) * fine + (hgNoise(grainP.yx * 97.0 + 3.0) - 0.5) * fine * 0.6;',
    'float pit = smoothstep(0.84, 0.95, hgNoise(grainP * 38.0 + 17.0)) * fine;',
    'float dark = smoothstep(0.8, 0.97, hgNoise(grainP * 150.0)) * fine, pale = smoothstep(0.86, 0.98, hgNoise(grainP * 120.0 + 9.0)) * fine;',
    // (every pour keyed by the slab between its cuts, the deck's too; the Ferry Building forecourt's
    // strips: the scan at 2.85 m, its wear at 7.1 m, the kerb's edge darker; capture-surface-scans.mjs's `ferry` window)
    'if (part < 0.5) cell = vec2(kNear - step(a, cut), jb - step(b, jb * SB + wobB));',
    'vec3 scan = texture2D(uMarinaConcrete, vHgSlab / 2.85).rgb;',
    'float tone = dot(scan, vec3(.21,.72,.07)) - .35;',
    'float wear = texture2D(uMarinaConcrete, vHgLocal.zx / 7.1).g - .35;',
    'float curb = 1. - smoothstep(.0, .18, vHgSlab.y);',
    'diffuseColor.rgb *= vec3(.92,.96,.99) * clamp(.98 + tone * .98 + wear * .36 - .13 * curb, .63, 1.28);',
    'hgHeight += tone * .0016;',
  ]) assert.ok(concrete.includes(line), `concrete.js: ${line}`);
  // (Market St's brick walk: the paver picture, sRGB and repeating, in world metres past the kerb's
  // 0.22 m, its colour the paver's own times the dry tint; capture-surface-scans.mjs SIDEWALK_BRICK)
  for (const line of [
    "const brick=new T.TextureLoader().load(new URL('./pier39/plaza-pavers.webp',import.meta.url).href);",
    'brick.wrapS=brick.wrapT=T.RepeatWrapping;brick.colorSpace=T.SRGBColorSpace;brick.anisotropy=8;',
  ]) assert.ok(roadside.includes(line), `roadside.js: ${line}`);
  for (const line of [
    'if (vHgPart > -1.5 && vHgPart < -.5 && vHgSlab.y > .22){',
    'vec4 bond=texture2D(uSidewalkBrick,vHgLocal.xz/3.2);',
    'vec3 paver=mix(vec3(.367,.231,.129),bond.rgb,bond.a);',
    'diffuseColor.rgb=paver*vec3(.62,.42,.36)*mix(1.,.64,hgWet);',
    'hgHeight=.004*dot(paver,vec3(.3,.59,.11));',
    'hgRough=.93;',
  ]) assert.ok(concrete.includes(line), `concrete.js: ${line}`);
  // (the material's origin, which `vHgLocal` is measured from, lies whole repeats of the paver off the city's)
  const origin = concrete.match(/export function createConcreteMaterial\(\{ origin = \[(-?\d+), 0, (-?\d+)\]/);
  assert.ok(origin && [origin[1], origin[2]].every((v) => Number.isInteger(Number(v) / 3.2)), `concrete.js's origin ${origin?.slice(1)}`);
  assert.ok(read('waterfront/city-surfaces/neighborhoods.mjs').includes("if(street==='Market St' && x > -2300 && x < -90) return -1;"), "neighborhoods.mjs: Market St's brick");
  // (forecourt.mjs: the strips the plaza fronts, their feet lowered to it and their tops the ferry paving)
  const forecourt = read('waterfront/street-fixes/forecourt.mjs');
  for (const line of [
    'export const FERRY_PAVING = -5;',
    'const drop = CURB_BASE_LIFT + 0.01;',
    'positions[i * 3 + 1] -= drop;',
    'part[start + 2] = part[start + 3] = FERRY_PAVING;',
  ]) assert.ok(forecourt.includes(line), `forecourt.mjs: ${line}`);
  // (the curb view's `aged` dressing, the gutters, the sidewalks' age and the kerbs' paint, and its
  // sidewalk backs and kerb feet are not drawn on the headset yet: README's list of what is not carried)
  assert.ok(read('waterfront/main.js').includes('const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);') && /pieces\(createCurbView\(\.\.\.given\)\)\)\([^\n]*\n\s*scene,\s*route,\s*routeCurbs,\s*world,\s*curbRoads\(roads\),\s*markings,\s*forecourt\.strips,\s*\{ aged: !low && params\.get\('roadWear'\) !== '0', path: trailEdge\(/.test(read('waterfront/main.js')), "main.js hands the forecourt's strips to the curb view");
  assert.ok(curbs.includes('export const MARINA_WALK_WIDTH=6.25;') && curbs.includes('export const CURB_STEP=2.5, CURB_WIDTH=2.35, CURB_CELL=16;'));
  const exporter = read('visionos/tools/export-scene.mjs');
  for (const line of [
    "finishOf: (segment) => (isHowardMedianPaving(segment) ? -4 : segment.width === MARINA_WALK_WIDTH ? -3 : sidewalkFinish(names.get(segment.edge), segment.a.x, segment.a.z)),",
    "const slabX = (seg, end) => seg[end].s ?? (seg[end].x * seg.dx + seg[end].z * seg.dz) / seg.len;",
    "face: { base: base(0.9), roughness: 0.9, metallic: 0, baseTex: pictures['deck-colour'], sidewalk: 'face' },",
    "segments.forEach((seg, i) => { if (ferry.has(seg)) for (const end of [0, 6]) finishFerryCurb(g.positions, slabs, partOf, i * 12 + end); });",
    "if (ferry.has(seg)) return 'ferry';",
    'const ferry = new Set(core.forecourt?.strips ?? []);',
    'const parts = curbParts(withEndRamps(segments, (seg) => ferry.has(seg)), mats, look, ferry);',
    "return finish === -3 ? 'marina' : finish === brick.part && mats.brick !== undefined ? 'brick' : 'deck';",
    'const t = brick.kerbBandM / seg.width, p2 = i * 12 + end + 2, p3 = p2 + 1;',
    'const uvBrick = (v) => [pos[v * 3] / brick.sizeM, -pos[v * 3 + 2] / brick.sizeM];',
  ]) assert.ok(exporter.includes(line), `export-scene.mjs: ${line}`);
});

test("the road wear is still wear.mjs decalMaterial's shader over index.js decalMesh, as road-wear.mjs bakes it", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const wear = read('waterfront/street-repairs/wear.mjs'), index = read('waterfront/street-repairs/index.js');
  const bake = read('visionos/tools/road-wear.mjs'), capture = read('visionos/tools/capture-scenery.mjs');
  // (road-wear.mjs wearTexel runs the shader line by line; srNoise its noise)
  for (const line of [
    'float srHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'f = f * f * (3. - 2. * f);',
    "const m = new T.MeshStandardMaterial({ name: 'fc:road-wear', vertexColors: true, transparent: true, roughness: 0.86, metalness: 0,",
    'vec2 e = h - abs(u);',
    'float aa = max(fwidth(min(e.x, e.y)), 1e-4);',
    'float rag = srNoise(w * 2.3) * .35 + srNoise(w * 7.) * .12;',
    'float d = min(e.x, e.y) - rag * min(h.x, h.y) * .6;',
    'a = smoothstep(0., .06 + aa, d);',
    'diffuseColor.rgb *= .85 + .3 * srNoise(w * 3.1) + .08 * srNoise(w * 19.);',
    'float r = length(u) / h.x;',
    'a = 1. - smoothstep(1. - aa / h.x * 2., 1., r);',
    'float rim = smoothstep(.84, .88, r);',
    'vec2 g = fract(u * 9.) - .5;',
    'float stud = smoothstep(.18, .12, length(g)) * (1. - rim);',
    'diffuseColor.rgb *= mix(.75 + .5 * stud, 1.45, rim) * (.85 + .3 * srNoise(w * 11.));',
    'srMetal = .55;',
    'float frame = step(min(e.x, e.y), .05);',
    'float slot = step(.45, fract(u.x / (2. * h.x) * 9.));',
    'diffuseColor.rgb *= mix(mix(1.4, .25, slot), 1.6, frame);',
    'a = smoothstep(0., aa, min(e.x, e.y));',
    'srMetal = .45;',
    'float across = abs(u.x) / h.x;',
    'a = (1. - smoothstep(.2, 1., across)) * (.45 + .55 * srNoise(vec2(w.x + w.y, w.x - w.y) * .35));',
    'a *= .6 + .4 * srNoise(w * 4.);',
    'a = smoothstep(0., .03 + aa, d) * smoothstep(.35, .75, srNoise(w * 3.3) * .7 + srNoise(w * 11.) * .3);',
    'diffuseColor.a *= a;',
    'metalnessFactor = max(metalnessFactor, srMetal);',
  ]) assert.ok(wear.includes(line), `wear.mjs: ${line}`);
  // (five shapes in that order, and no sixth)
  assert.equal((wear.slice(wear.indexOf('export function decalMaterial'), wear.indexOf('export function hedgeTexture')).match(/if \(vSrShape < /g) ?? []).length, 4);
  for (const line of [
    'if (wear.length) group.add(decalMesh(wear, road, 0.2705));',
    "for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {",
    'rgba.push(c.r, c.g, c.b, d.alpha); uv.push(hx * a, hy * b); half.push(hx, hy); shape.push(d.shape);',
    "mesh.name = 'Embarcadero and Jefferson road wear (patches, manholes, drains, oil lines, faded old paint)';",
  ]) assert.ok(index.includes(line), `index.js: ${line}`);
  for (const line of [
    "const rag = srNoise(wx * 2.3, wz * 2.3) * 0.35 + srNoise(wx * 7, wz * 7) * 0.12;",
    'a = (1 - smoothstep(0.2, 1, across)) * (0.45 + 0.55 * srNoise((wx + wz) * 0.35, (wx - wz) * 0.35));',
    "export const WEAR_MATERIAL = 'fc:road-wear';",
  ]) assert.ok(bake.includes(line), `road-wear.mjs: ${line}`);
  assert.ok(main.includes('addStreetRepairs(scene, { world, roads, routeCurbs });'), "main.js: the street repairs over the game's roads and route kerbs, as export-scene calls them");
  assert.ok(capture.includes("&& m.name !== 'fc:road-wear';"), 'the scenery capture leaves the game\'s wear mesh out');
});

test("the asphalt's saw-cut patches are still asphalt-wear.mjs's on the road materials, with road-patches.mjs's numbers", async () => {
  const { PATCH: P } = await import('../tools/road-patches.mjs');
  const wear = read('waterfront/city/asphalt-wear.mjs'), surface = read('waterfront/city/surface.js');
  const materials = read('src/render/materials.ts'), detail = read('src/render/street-detail.ts'), exporter = read('visionos/tools/export-scene.mjs');
  const g = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
  // (road-patches.mjs patchOf, edgeAt, darkening and wearsColour run these lines)
  for (const line of [
    // (today's desktop page, `streets`, fades them at .14 to .42 m a pixel and lays them only off the
    // ribbons, whose own street wear (repaved lanes, oil bands, cracks, covers) and the aged grey of
    // old asphalt are not carried yet: the headset keeps the Low page's fade on every road, README)
    `float fcWear = 1.0 - smoothstep( \${streets ? '0.14, 0.42' : '${g(P.wear[0])}, ${g(P.wear[1])}'}, fcPixelM );`,
    '${ribbon && streets ? \'\' : SAW_CUTS}',
    `if ( fcWear > 0.0 && top < ${g(P.asphalt.top)} && range < ${g(P.asphalt.range)} && face.y * face.y > ${g(P.asphalt.flat)} * dot( face, face ) ) {`,
    'float top = max( vColor.r, max( vColor.g, vColor.b ) );',
    'float range = top - min( vColor.r, min( vColor.g, vColor.b ) );',
    'vec3 face = cross( dFdx( vFcWorld ), dFdy( vFcWorld ) );',
    `vec2 cell = floor( fcP / ${g(P.cellM)} );`,
    'float seed = fcRand( cell + 17.0 );',
    `if ( seed > ${g(P.seedFrom)} ) {`,
    `vec2 halfSize = vec2( ${g(P.halfBase[0])}, ${g(P.halfBase[1])} ) + vec2( ${g(P.halfSpread[0])}, ${g(P.halfSpread[1])} ) * fract( seed * vec2( ${g(P.halfMul[0])}, ${g(P.halfMul[1])} ) );`,
    'vec2 offset = vec2( fcRand( cell ), fcRand( cell - 8.0 ) ) * 2.0 - 1.0;',
    `vec2 p = fcP - ( cell * ${g(P.cellM)} + ${g(P.cellM / 2)} ) - offset * ( ${g(P.inset)} - length( halfSize ) );`,
    `vec2 axis = seed > ${g(P.skewFrom)} ? vec2( ${g(P.axes.skew[0])}, ${g(P.axes.skew[1])} ) : vec2( ${g(P.axes.grid[0])}, ${g(P.axes.grid[1])} );`,
    'vec2 q = abs( vec2( dot( p, axis ), dot( p, vec2( -axis.y, axis.x ) ) ) );',
    `if ( offset.x < ${g(P.swapBelow)} ) q = q.yx;`,
    'q -= halfSize;',
    `float edge = max( max( q.x, q.y ), ( q.x + q.y ) * ${g(P.corner[0])} + ${g(P.corner[1])} );`,
    `edge += ( fcG - 0.5 ) * ${g(P.wobble)} + fcFine * fcFineVisible * 0.048;`,
    `float aa = ${g(P.aa[0])} + ${g(P.aa[1])} * fcPixelM;`,
    'float fill = 1.0 - smoothstep( -aa, aa, edge );',
    `float seal = 1.0 - smoothstep( ${g(P.seal.line[0])}, ${g(P.seal.line[1])} + aa, abs( edge ) );`,
    `seal *= 1.0 - smoothstep( ${g(P.seal.near[0])}, ${g(P.seal.near[1])}, fcPixelM );`,
    `tone *= ( 1.0 - fill * ( ${g(P.dark[0])} + offset.y * ${g(P.dark[1])} ) ) * ( 1.0 - seal * ( ${g(P.seal.dark[0])} + ${g(P.seal.dark[1])} * fcG ) );`,
    'diffuseColor.rgb *= mix( vec3( 1.0 ), tone, fcWear );',
  ]) assert.ok(wear.includes(line), `asphalt-wear.mjs: ${line}`);
  // (on the tile roads, the uv roads and the freeways, and the junction boxes are drawn in the road material)
  assert.ok(surface.includes('for (const road of [shared.road, shared.roadUv, shared.freewayUv]) {\n    installAsphaltWear(road, { streets: streetWear, aged: agedRoads });'), 'surface.js installs it on the three road materials');
  assert.ok(detail.includes('const patch = new THREE.Mesh(geometryFromMeshData(m.patch), this.opts.materials.road);'), 'junction boxes in the road material');
  assert.equal((exporter.match(/patchSurfaces\.push\(/g) ?? []).length, 2, 'the exporter cuts the patches from the tile roads and the junction boxes');
  // (GRAIN_PARS: the hash, the noise, the footprint and the road's grain, as fcRand, fcN, fcG run them)
  for (const line of [
    'p = fract( p * vec2( 123.34, 456.21 ) );',
    'p += dot( p, p + 45.32 );',
    'return fract( p.x * p.y );',
    'vec2 u = f * f * ( 3.0 - 2.0 * f );',
    'return mix( mix( fcRand( i ), fcRand( i + vec2( 1.0, 0.0 ) ), u.x ),',
    '            mix( fcRand( i + vec2( 0.0, 1.0 ) ), fcRand( i + 1.0 ), u.x ), u.y );',
    // (the pixel's footprint, read in view space for its digits: the same lengths as the world's)
    'float fcPixelM = max( length( dFdx( vViewPosition ) ), length( dFdy( vViewPosition ) ) );',
    `float fcG = fcN( fcP * \${scale.toFixed(3)} ) * ${g(P.grainMix[0])} + fcN( fcP * \${(scale * 7.3).toFixed(3)} ) * ${g(P.grainMix[1])};`,
    'const road = roadMaterial("fc:road", patchGrainShader(0.10, 0.35, true));',
    'const grain = patchGrainShader(0.10, 0.35, true);',
  ]) assert.ok(materials.includes(line), `materials.ts: ${line}`);
  assert.equal(P.grain[0].toFixed(3), (0.35).toFixed(3));
  assert.equal(P.grain[1].toFixed(3), (0.35 * 7.3).toFixed(3));
});

test("the road paint is still worn by road-paint.js's film as markings.js and city.js wear it, as capture-road-paint.mjs and the exporter carry it", async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const paint = read('waterfront/city-surfaces/road-paint.js'), markings = read('waterfront/markings.js'), city = read('waterfront/city.js');
  const detail = read('src/render/street-detail.ts'), tool = read('visionos/tools/capture-road-paint.mjs'), exporter = read('visionos/tools/export-scene.mjs');
  const { PAINT, PAINT_WEAR, PAINT_FAR } = await import('../tools/capture-road-paint.mjs');
  // (the film, its size, the threshold's noise and the cover; capture-road-paint.mjs paintVar and paintPictures run these)
  for (const line of [
    `export const PAINT_FILM_M = ${PAINT.filmM.toFixed(1)};`,
    "['film', 'road-paint_albedo.webp', T.SRGBColorSpace],",
    "['normal', 'road-paint_normal.webp', T.NoColorSpace],",
    "['orm', 'road-paint_orm.webp', T.NoColorSpace],",
    'float paintHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'f = f * f * (3. - 2. * f);',
    `export function wearPaint(material, { centred = false, wear = 0.3, spread = 0.3, normal = ${PAINT.normalK}, chain = null, key = '' } = {}) {`,
    'vec2 paintUv = vPaintWorld.xz / PAINT_FILM_M;',
    'vec4 paintTex = texture2D(paintFilm, paintUv);',
    'float paintVar = .65 * paintNoise(vPaintWorld.xz / 2.3) + .35 * paintNoise(vPaintWorld.xz / 9.1 + 7.);',
    'float paintWorn = clamp(paintWear + (paintVar - .5) * 2. * paintSpread, .02, .93);',
    `float paintAaa = max(fwidth(paintTex.a), ${String(PAINT.aa).replace(/^0/, '')});`,
    'float paintKeep = smoothstep(paintWorn - paintAaa, paintWorn + paintAaa, paintTex.a);',
    'diffuseColor.a *= mix(1., paintCover, paintReady);',
    'diffuseColor.rgb *= mix(vec3(1.), paintTex.rgb, paintReady);',
    'roughnessFactor = mix(roughnessFactor, paintOrmTex.g, paintReady);',
    'normal = normalize(normal + paintReady * paintNormalK * (mat3(viewMatrix) * vec3(paintN.x, 0., paintN.y)));',
    'reflectedLight.indirectDiffuse *= mix(1., paintOrmTex.r, paintReady);',
    // (not carried: the bite out of the edges)
    'float paintBite = .004 + (1. - paintTex.a) * .03;',
    // (the far fade: carried in the opacity's own mip levels, capture-road-paint.mjs paintOpacityMips)
    `float paintFar = smoothstep(${String(PAINT_FAR.from).replace(/^0/, '')}, ${String(PAINT_FAR.to).replace(/^0/, '')}, length(fwidth(paintUv)));`,
    `paintKeep = mix(paintKeep, ${1 + PAINT_FAR.over} - paintWorn, paintFar);`,
    `wearPaint(copy, { wear: ${PAINT_WEAR.junctions.wear}, spread: ${PAINT_WEAR.junctions.spread}, chain: material.onBeforeCompile, key: material.customProgramCacheKey() });`,
  ]) assert.ok(paint.includes(line), `road-paint.js: ${line}`);
  // (the route's stripes, see-through at .92 and worn .2 give or take .22; the junctions' bars worn as above at full)
  assert.ok(markings.includes(`return wearPaint(new T.MeshStandardMaterial({name:'fc:lane-paint',vertexColors:true,side:T.DoubleSide,transparent:true,opacity:${String(PAINT_WEAR.stripes.opacity).replace(/^0/, '')},`), 'markings.js: the stripes\' paint');
  assert.ok(markings.includes(`roughness:.7,metalness:0,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}),{centred:true,wear:${String(PAINT_WEAR.stripes.wear).replace(/^0/, '')},spread:${PAINT_WEAR.stripes.spread.toString().replace(/^0/, '')}});`), 'markings.js: the stripes\' wear');
  assert.ok(city.includes('paintForCell: (junctions, base) => wornJunctionPaint(crosswalkFinish.materialFor(junctions, base)),'), 'city.js: the junctions\' paint worn');
  assert.ok(detail.includes('this.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, name: "fc:road-paint" });'), 'street-detail.ts: the bars\' paint');
  // (the tool's GLSL as JavaScript, and the exporter's use of it)
  for (const line of [
    'return fract(f(f(Math.sin(f(f(px * f(127.1)) + f(py * f(311.7))))) * f(43758.5453)));',
    'return f(f(f(0.65) * paintNoise(f(x / f(2.3)), f(z / f(2.3)))) + f(f(0.35) * paintNoise(f(f(x / f(9.1)) + 7), f(f(z / f(9.1)) + 7))));',
    'return Math.min(0.93, Math.max(0.02, wear + (paintVar(x, z) - 0.5) * 2 * spread));',
  ]) assert.ok(tool.includes(line), `capture-road-paint.mjs: ${line}`);
  for (const line of [
    "if (rgb[0] > rgb[2] * 2 && rgb[0] > rgb[1]) return 'lane-gold';",
    "const worn = wornPaintPart(positions, indices, PAINT_WEAR.stripes);",
    "return { material: paintMaterial(id, rgb, 'stripes'), ...worn.part };",
  ]) assert.ok(exporter.includes(line), `export-scene.mjs: the stripes worn: ${line}`);
  assert.ok(exporter.includes("const mat = paintMaterial('road-paint', mean, 'junctions');"), 'export-scene.mjs: the bars worn');
  // (the far fade's levels reach the city file and the app reads them as the texture's own, by the larger span)
  assert.ok(exporter.includes('baseTex: paintTex.colour, opacityTex: paintTex.opacity, opacityMips, normalTex: paintTex.normal,'), 'export-scene.mjs: the paint\'s opacity mips');
  const builder = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/FCMeshRealityKit.swift');
  for (const line of [
    'if let opacity = try texture(m.opacityTex, .raw, opacity: true, mips: m.opacityMips ?? []) {',
    'if !mips.isEmpty, levels.count == mips.count + 1,',
    'let mipped = opacity ? FCMeshBuilder.mippedOpacity(levels) : FCMeshBuilder.mippedColour(levels) {',
    'sampler.maxAnisotropy = m.anisotropy ?? (opacity && !mips.isEmpty ? 1 : options.anisotropy)',
    'descriptor.mipmapLevelCount = staging.count',
  ]) assert.ok(builder.includes(line), `FCMeshRealityKit.swift: ${line}`);
});

test("the facade looks still sort buildings as the game's building shader tells them apart, and the capture's two edits still land", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const shader = read('src/render/materials.ts'), kit = read('src/render/facade-textures.ts'), grid = read('src/render/tile-geometry.ts');
  const styles = read('visionos/tools/facade-styles.mjs'), capture = read('visionos/tools/capture-facades.mjs');
  // facade-styles.mjs kitLayerFor, glassStock, isOld, the dark trim, the arches, the glazing classes
  for (const line of [
    '  if ( family < 3.5 ) return seed > 0.55 && rows < 3.9 ? 4 : 3;',
    '  int fcKitIx = fcKitLayerFor( fcFamily, fcSeed, vFcBuilding.z / fcBaseGrid.y );',
    '    float tint = fract( fcSeed * 17.41 + fcSeed * fcSeed * 41.27 );',
    '    vec3 glassTint = tint < 0.25 ? vec3( 0.105, 0.071, 0.048 ) :',
    '                     ( tint < 0.52 ? vec3( 0.047, 0.104, 0.098 ) :',
    '                     ( tint < 0.78 ? vec3( 0.057, 0.088, 0.143 ) : vec3( 0.087, 0.082, 0.091 ) ) );',
    '    if ( vFcFacade.z > 0.01 && vFcFacade.z < 0.37 ) win = vec4( 0.5 + ( win.xy - 0.5 ) * 0.78, win.z * 0.8, min( 0.95, win.w + 0.06 ) );',
    '  fcTrimColor = mix( fcTrimColor, mix( vec3( 0.105, 0.11, 0.098 ), fcTrimColor, step( 0.44, fcSeed ) ), fcHome * 0.72 );',
    '    float arch = ( fcStone * step( 0.35, fcSeed ) + fcHome * step( 0.72, fcSeed ) ) * ( shop ? 0.0 : 1.0 );',
    '  if ( vFcFacade.w < 0.5 && fcGlaze > 0.04 ) {',
    '  float shopH = g >= 0.8 ? 5.0 : ( g >= 0.35 ? max( floorH, 3.8 ) : 0.0 );',
    '      float grouped = fcBaseGrid.x * ( 2.0 + step( 0.55, fcSeed ) );',
  ]) assert.ok(shader.includes(line) || kit.includes(line), `the building shader no longer has: ${line}`);
  assert.ok(grid.includes('  const shopH = g >= 0.8 ? 5.0 : g >= 0.35 ? Math.max(floorH, 3.8) : 0;'));
  for (const line of [
    "export const kitLayerFor = (family, seed, rows = 0) => (family < 0.5 ? 0 : family < 1.5 ? 1 : family < 2.5 ? 2 : family < 3.5 ? (seed > 0.55 && rows < 3.9 ? 4 : 3) : 5);",
    "export const rowsOf = (b) => b.height / facadeGrid(b.storeyM, b.glazing).floorH;",
    "  const t = seed * 17.41 + seed * seed * 41.27, f = t - Math.floor(t);",
    "  return f < 0.25 ? 0 : f < 0.52 ? 1 : f < 0.78 ? 2 : 3;",
    "export const isOld = (date) => date > 0.01 && date < 0.37;",
    "  if (layer === 3 && b.seed < 0.44) parts.push('dark');",
    "  if ((layer === 0 && b.seed > 0.35) || (layer === 4 && b.seed > 0.72)) parts.push('arched');",
    "  { id: 'none', below: 0.04 }, { id: 'blank', below: 0.2 }, { id: 'low', below: 0.35 }, { id: 'mid', below: 0.8 }, { id: 'high', below: Infinity },",
    "  const group = 2 + (rep.seed > 0.55 ? 1 : 0);",
  ]) assert.ok(styles.includes(line), `facade-styles.mjs no longer has: ${line}`);
  // the capture's two edits: the eye a picture keeps (the world's way to it, in view space as the shader now reads it), and the kit's stretch to repeat with the piece
  assert.ok(shader.includes('    vec3 wallView = normalize( cross( px, py ) ), eyeView = normalize( vViewPosition );'));
  assert.ok(shader.includes('    vec3 eye = inverseTransformDirection( eyeView, viewMatrix );'));
  assert.ok(shader.includes('  vec2 fcKitUv = vFcUv / fcKitSpec.w + vec2( fract( fcSeed * 7.13 ), 0.0 );'));
  assert.ok(capture.includes("  eye: ['vec3 wallView = normalize( cross( px, py ) ), eyeView = normalize( vViewPosition );', 'vec3 wallView = normalize( cross( px, py ) ), eyeView = normalize( ( viewMatrix * vec4( fcCaptureEye, 0.0 ) ).xyz );'],"));
  assert.ok(capture.includes("  kit: ['vec2 fcKitUv = vFcUv / fcKitSpec.w + vec2( fract( fcSeed * 7.13 ), 0.0 );', 'vec2 fcKitUv = vFcUv / ( fcKitSpec.w * fcCaptureKitStretch ) + vec2( fract( fcSeed * 7.13 ), 0.0 );'],"));
  // city.js: the kit and the atlas wrap the shared building material, in that order, with the city's materials
  const city = read('waterfront/city.js');
  for (const line of [
    "  const materials = createCityMaterials({ heightFog, streetWear: !low && query.get('roadWear') !== '0', agedRoads: query.get('roadAge') !== '0', wallLight: !low && query.get('wallLight') !== '0' });",
    "  const facadeKit = loadFacadeTextures(shared, bytes, { anisotropy, tier: query.get('wallPictures') === '0' ? 'none' : tier, sendLayer: smallWallsFirst() ? sendLayer : null });",
    "  const windowAtlas = loadWindowAtlas(shared, bytes, { anisotropy: 8, tier: low ? 'low' : 'high' });",
  ]) assert.ok(city.includes(line), `waterfront/city.js no longer has: ${line}`);
  assert.ok(read('waterfront/city/surface.js').includes("  clear: Object.freeze({ wet: 0.06, night: 0.04 }),"));
});

test('the playground is still attached, offered, begun, ended, keyed, padded, worded and drawn as main.js, playground/index.js, view.js and light-beam.js have it', async () => {
  const { PLAYGROUND, PLAYGROUND_WORDS, PLAYGROUND_VIEW } = await import('../core/playground.mjs');
  const { OFFER } = await import('../../waterfront/playground/travel.mjs');
  const { HOLD } = await import('../../waterfront/loops/hold.mjs');
  const main = read('waterfront/main.js'), index = read('waterfront/playground/index.js'), view = read('waterfront/playground/view.js');
  const beam = read('waterfront/light-beam.js'), travel = read('waterfront/playground/travel.mjs'), pad = read('waterfront/playground/pad.mjs');
  const core = read('visionos/core/drive-core.mjs'), ours = read('visionos/core/playground.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: what the page is handed each frame (the core's `look`), act.place, and the controller's presses (menuPad)
  inOrder(main, ['attachPlayground({', 'mode, car, walking: walking.player, riding: riding ? (riding.tram ? \'tram\' : \'car\') : null,',
    "fare, menuOpen: !$('options').hidden, cameraMode, eyeLevel: eyeLevel || walking.riding, autopilot, autopilotEnded,",
    'place: (p, { keepDriving } = {}) => { waterCrash.reset(); return recoverCab({ ...p, y: ground(p.x, p.z) }, { keepDriving }); },'], 'main.js (attachPlayground)');
  inOrder(main, ['const edge = (i) => { const p = !!pad.buttons[i]?.pressed, was = menuPadHeld.get(i); menuPadHeld.set(i, p); return p && !was; };',
    'a = edge(0), b = edge(1), x = edge(PAD.x), y = edge(PAD.y);', 'if (a || b || x || y) {',
    // (y: a mission's other button, 'second' (pad-buttons.mjs cardY); the playground's padCard and the race's take no Y, and the drive has no missions)
    "const driving = drivesOn(Math.hypot(car.speed, car.lateral), pad.buttons[PAD.rt]?.value ?? 0), press = { a, b, x: x && !gunplay?.armed, y, driving };",
    "if ((mode === 'driver' && [missions(), globalThis.__fogPlayground, globalThis.__fogLoops].some((part) => part?.padCard?.(press))) || (a || b || x) && race?.padCard({ a, b, driving, car })) { menuPadLatched = true; return true; }",
    'if (menuPadLatched && [0, 1, 2, 3, 9].some(i => pad.buttons[i]?.pressed)) return true;', 'menuPadLatched = false;'], 'main.js (menuPad)');
  inOrder(main, ['padInMenu = menuPad(pad);', "farePadHeld = !!pad?.buttons[PAD.x]?.pressed;"], 'main.js (a taken press asks for no fare)');
  inOrder(core, ['const view = eyeView();',
    "playgroundSeen = { look: { mode: guided ? 'tour' : 'driver', car, walking: null, fare: shift?.fare ?? null, menuOpen: false, cameraMode: 'bonnet', autopilot: null,",
    'raceBusy: Boolean(race?.keyMap()) }, view, ms: runMs(tick, DT) };'], 'drive-core.mjs (the page\'s look)');
  // -- index.js: the list, the offer, begin, end, keys, the pad, the sample, the run box and the frame's tick
  inOrder(index, ['for (const c of ALL_CHALLENGES) {', 'const r = resolveChallenge(c, { trucks, roads, world, ground });'], 'index.js (the list)');
  inOrder(index, ['const RESULT = { s: 5, m: 12 };', 'const STANDS = 1.4;'], 'index.js (constants)');
  inOrder(index, ['const raceBusy = () => Boolean(race?.locked?.());',
    'const eligible = (g) => !missions()?.live?.() && cardAllowed({ car: g.car, menuOpen: g.menuOpen, mode: g.mode, raceBusy: raceBusy(), fare: g.fare });',
    'const speedOf = (g) => (g.walking ? 0 : Math.abs(g.car?.speed ?? 0));', 'const away = (c, me) => Math.hypot(c.start.x - me.x, c.start.z - me.z);',
    'function showOffer(c, g) {', "phase = 'intro'; current = c; clearCard();", "put(line.name, k.label); put(line.goal, k.goal(c, 'card'));",
    'function keepOffer(g) {', "put(line.key, withName('Play', 'Y', 'X'));", 'const rolls = speedOf(g) > STANDS;'], 'index.js (the offer)');
  inOrder(index, ['function begin(id) {', 'run = createRun(c, { roads, world, ground, trucks });',
    'if (c.start.heading !== undefined && KINDS[c.kind].placed) {', "act.place({ x: c.start.x, z: c.start.z, heading: c.start.heading }, { keepDriving: c.kind === 'trial' });",
    "phase = 'count'; countLeft = RULES.countdown; runT = 0; lastResult = null; gone = createGone();", 'const { task, snaps } = KINDS[c.kind];',
    "put(countTask, snaps ? withName(task(c), 'K', null) : task(c));", "emit({ type: 'start', id: c.id, kind: c.kind });"], 'index.js (begin)');
  inOrder(index, ['function end(out) {', "phase = 'result'; clearCard(); hush(); read.s = 0;", "card.append(el('div', { className: 'kick', textContent: c.name }));",
    "const retry = button('Retry', nameOf('Y', 'A'), 'go', () => begin(c.id)), close = button('Drive on', nameOf('X', 'B'), '', () => finishResult());",
    "if (out.status === 'done') {", 'const rec = bests.record(c.id, out.result);', 'lastResult = { id: c.id, ...out.result, isNew: rec.isNew, best: rec.best.score };',
    "card.append(el('div', { className: 'score', textContent: out.result.score.toLocaleString('en-US') }));",
    "} else card.append(el('div', { className: 'detail', textContent: 'No medal this time' }));",
    "if (rec.isNew && rec.previous) card.append(el('div', { className: 'newbest', textContent: 'NEW BEST' }));",
    "el('div', { className: 'best', textContent: rec.isNew ? (rec.previous ? `Last best ${rec.previous.score}` : 'Your first run here') : `Your best ${rec.best.score}` }));",
    "emit({ type: 'result', id: c.id, kind: c.kind, district: c.district, score: out.result.score, medal: out.result.medal, previousMedal: rec.previous?.medal ?? null, medalUp: rec.medalUp, isNew: rec.isNew });",
    'lastResult = { id: c.id, failed: out.reason };', 'const [head, rest] = whyEnded(out.reason);', "card.append(el('h2', { textContent: head }));",
    "if (rest) card.append(el('div', { className: 'detail', textContent: rest }));", "emit({ type: 'fail', id: c.id, kind: c.kind, reason: out.reason });",
    'run = null;', "function finishResult() { clearCard(); phase = 'free'; aside.put(current?.id); current = null; }",
    "function quit() { if (phase === 'run' || phase === 'count') { aside.put(current.id); drop(); } }",
    "if (phase === 'run' || phase === 'count') emit({ type: 'fail', id: current.id, kind: current.kind, reason: 'left' });"], 'index.js (end, quit)');
  inOrder(index, ["stopKey(() => { quit(); return true; }, () => (phase === 'count' || phase === 'run') && !cityMap.isOpen && !gunOut());",
    "if (key === 'y') { if (phase === 'result' || offered()) begin(current.id); return; }", "if (key === 'x') {",
    "else if (phase === 'result' || (offered() && !gunOut())) finishResult();",
    "if (key === 'k' && phase === 'run' && current && KINDS[current.kind].snaps) snapAsked = 'key';"], 'index.js (keys)');
  inOrder(index, ['function sample(g, dt) {', 'const flat = Math.hypot(pose.fx, pose.fz) || 1;',
    'return { t: runT, dt, car: g.car, onFoot: g.walking ? { x: g.walking.x, z: g.walking.z } : null, view: pose };',
    'const v = Math.max(0, Math.min(1, Number(m.value) || 0)), hot = v >= (m.warn ?? 0.75);', "box.gaugeBar.style.background = m.tone && !hot ? m.tone : '';",
    'function hud(h, g) {', 'put(box.clock, clock(h.clock));', "box.clock.classList.toggle('urgent', !KINDS[current.kind].countsUp && h.clock < 10);",
    "put(box.lines, h.lines.join('\\n'));", 'gauge(h.meter);', "box.bar.style.width = Math.round(100 * Math.max(0, Math.min(1, h.progress))) + '%';",
    // (since Dec 30 a target may carry `aim`, a point ahead along the streets, and `metres`, the drive there: only a
    // delivery does, kinds/delivery.mjs, which the drive does not run (core/playground.mjs RUNS_HERE): for the rest the same)
    'const to = h.target.aim ?? h.target, far = h.target.metres ?? Math.hypot(h.target.x - me.x, h.target.z - me.z);',
    'const bearing = Math.atan2(to.x - me.x, -(to.z - me.z)), look = Math.atan2(viewDir.x, -viewDir.z);',
    "put(arrow.querySelector('span'), h.target.way ? h.target.label : `${h.target.label} · ${distanceText(far)}`);",
    'const n = KINDS[current.kind].notify?.(e, current);', 'if (n.toast) toast(n.toast, n.seconds);',
    "if (n.emit) { const { type, ...rest } = n.emit; emit({ type, id: current.id, kind: current.kind, ...rest }); }"], 'index.js (sample, run box, arrow, notes)');
  // (since Dec 30 the marker put away, or beside where a drive begins or a jump lands, is travel.mjs createPutAway's, issue 904:
  // the core makes its own the same way, core/playground.mjs `aside`, a new one each drive, framed each tick; no jumps or map picks)
  inOrder(index, ["import { cardAllowed, createGone, createPutAway, fareLeads, jumpTarget, offersAt } from './travel.mjs';",
    'const aside = createPutAway(list, RULES.rearm); // (the one that offers nothing for now)'], 'index.js (put away)');
  inOrder(travel, ['export function createPutAway(list, rearm) {', 'let one = null, fresh = true;',
    'const beside = (at) => { let best = null, bd = rearm; for (const c of list) { const d = away(c, at); if (d < bd) { bd = d; best = c; } } return best; };',
    'put(id) { one = list.find((c) => c.id === id) ?? null; },', 'frame(at, menu = false) {', 'if (menu) fresh = true;',
    'else if (at && fresh) { fresh = false; one = beside(at); }', 'else if (at && one && away(one, at) > rearm) one = null;'], 'travel.mjs (createPutAway)');
  inOrder(index, ['const dt = Math.min(0.2, Math.max(0, (ms - lastFrame) / 1000));', "aside.frame(me, g.mode === 'intro');",
    "if (g.mode !== 'driver' || raceBusy()) { quit(); if (phase === 'result') finishResult(); }",
    "const hideMarkers = g.mode === 'intro' || raceBusy() || Boolean(g.autopilot) || Boolean(missions()?.live?.()) ||", "(g.mode !== 'flight' && (g.walking ? g.eyeLevel : g.cameraMode === 'cabin'));",
    "if (phase === 'free' && me && !hop.on && eligible(g)) {",
    'if (best && best.id !== aside.id() && offersAt({ d: bd, speed: speedOf(g), mine: best.id === waypoint?.id || best.id === cameTo, rest: resting() }, RULES)) showOffer(best, g);',
    "} else if (phase === 'intro') {", 'if (me && eligible(g) && offersAt({ d: away(current, me), speed: speedOf(g), up: true }, RULES)) keepOffer(g);',
    "else { aside.put(null); phase = 'free'; current = null; clearCard(); }",
    "} else if (phase === 'result' && me) {", 'if (read.s < RESULT.s) { if (!g.menuOpen && !cityMap.isOpen) read.s += dt; read.x = me.x; read.z = me.z; }',
    'else if (Math.hypot(me.x - read.x, me.z - read.z) > RESULT.m) finishResult();',
    "} else if (phase === 'count') {", 'countLeft -= dt;', "put(countNo, countLeft > 0 ? String(Math.ceil(countLeft)) : 'GO!');", 'if (countLeft <= -0.5) count.hidden = true;',
    "if (countLeft <= 0 && phase === 'count') { phase = 'run'; runT = 0; countTask.hidden = true; }", "} else if (phase === 'run') {",
    'if (countLeft > -0.5) { countLeft -= dt; if (countLeft <= -0.5) count.hidden = true; }', 'runT += dt;',
    'const out = run.step(s);', 'onEvents(out.events, g);', "if (out.status !== 'running') end(out);", 'else if (gone(me, out.hud.target)) quit();', 'else hud(out.hud, g);',
    "view.update(dt, camera.position, { active: phase === 'run' || phase === 'count' ? current?.id : null, hidden: hideMarkers, targetAt: phase === 'run' ? run?.state.hud.target : null,",
    "quiet: phase !== 'run' && phase !== 'count' && (g.fare?.phase === 'pickup' || g.fare?.phase === 'drop') });"], 'index.js (tick)');
  inOrder(index, ['padCard({ a = false, b = false, x = false, driving = false } = {}) {',
    'const press = cardPad({ a, b, driving }), what = current && cardPadAction(phase, { a: press.start, b: press.close, x });',
    // (since Dec 30 through pad.mjs meantForMarker: the drive has no loops queue to hide the line and no missions, so an
    // offer is always seen there and the core's pad needs no such test)
    "if (!what || (phase === 'intro' && !meantForMarker({ seen: offered(), unread: Boolean(missions()?.unread?.()) }))) return false;",
    "if (what === 'start') begin(current.id); else if (what === 'leave') { const on = current; holdToStop(quit, () => current === on && (phase === 'count' || phase === 'run')); } else finishResult();",
    'return x || press.taken;'], 'index.js (padCard)');
  inOrder(index, ['function toast(text, seconds = 2.2) {', "if (phase === 'run' && countLeft > -0.5) { countLeft = -0.5; count.hidden = true; }"], 'index.js (toast)');
  inOrder(travel, ['export const OFFER = Object.freeze({ goneM: 22, standMps: 2 });', 'if (d > (up ? OFFER.goneM : markerReach) || (!up && speed > markerSpeed)) return false;',
    'return !rest || mine || up || speed <= OFFER.standMps;'], 'travel.mjs (offersAt)');
  inOrder(pad, ["if (phase === 'intro') return x ? 'start' : null;", "if (phase === 'count' || phase === 'run') return x ? 'leave' : null;",
    "if (phase === 'result') return a ? 'start' : b || x ? 'close' : null;", 'export const meantForMarker = ({ seen, unread = false }) => Boolean(seen || unread);'], 'pad.mjs (cardPadAction, meantForMarker)');
  // -- view.js and light-beam.js: the markers' look (PLAYGROUND_VIEW)
  inOrder(view, ['const COLUMN_H = 70;', 'const ringGeo = new T.RingGeometry(4.2, 5.4, 48);', 'badge.center.set(0.16, 0);', 'badge.position.y = 5;',
    'm.g.visible = !hidden && !active && d < 2600;', 'const s = Math.max(5, Math.min(60, d * 0.045));', 'm.badge.scale.set(s * 3.2, s, 1);', 'm.badge.position.y = 5 + Math.min(40, d * 0.02);',
    'if (quiet) m.beam.visible = false; else updateBeam(m.beam, Math.hypot(d, air), { opacity: 0.75 });', 'm.badge.visible = !quiet && (air > 40 || d < 300);',
    // (since Dec 30 a badge gets its picture the first time it shows, one a frame: PlaygroundMarks.pictured)
    'if (m.badge.visible && m.badge.material.map === NO_BADGE) {', 'if (drew) m.badge.visible = false;', 'else { m.badge.material.map = m.picture(); drew = true; }',
    'm.ring.material.opacity = 0.55 + 0.3 * Math.sin(clock * 3 + id.length);', 'target.position.set(targetAt.x, ground(targetAt.x, targetAt.z), targetAt.z);',
    'updateBeam(targetBeam, target.position.distanceTo(eye), { opacity: 0.95, wide: 5 });', 'targetRing.material.opacity = 0.6 + 0.35 * Math.sin(clock * 6);'], 'view.js');
  inOrder(view, ['clock += dt;', 'let drew = false;', 'for (const [id, m] of markers) {'], 'view.js (update)');
  inOrder(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Playground.swift'), ['var drew = false', 'for m in info.markers {',
    'var badgeShown = !shown.quiet && (air > v.badge.air || d < v.badge.near)', 'if badgeShown && !pictured.contains(m.id) {', 'if drew {', 'badgeShown = false',
    'pictured.insert(m.id)', 'drew = true'], 'Playground.swift (PlaygroundMarks.update)');
  inOrder(beam, ['float middle = dot(normalize(vOut), normalize(vEye));', 'gl_FragColor = vec4(color, middle * middle * pow(1.0 - vUp, 1.3) * opacity);',
    'export const beamGeometry = (height, radius = 1.5) => new T.CylinderGeometry(radius, radius, height, 24, 1, true).translate(0, height / 2, 0);',
    'export function updateBeam(beam, far, { opacity = 1, wide = 6 } = {}) {', 'const strength = opacity * T.MathUtils.smoothstep(far, 14, 45), width = T.MathUtils.clamp(far / 150, 1, wide);',
    'beam.visible = strength > 0.01;', 'beam.scale.set(width, 1, width);', 'beam.material.uniforms.opacity.value = strength;'], 'light-beam.js');
  assert.deepEqual(missed, []);
  // the numbers and words the core keeps, against those lines
  assert.deepEqual([PLAYGROUND.frameMax, PLAYGROUND.toast, PLAYGROUND.go, PLAYGROUND.urgent, PLAYGROUND.stands, PLAYGROUND.result.s, PLAYGROUND.result.m], [0.2, 2.2, 0.5, 10, 1.4, 5, 12]);
  assert.deepEqual([OFFER.goneM, OFFER.standMps, HOLD.s, HOLD.button], [22, 2, 0.7, 2]);
  const W = PLAYGROUND_WORDS;
  assert.deepEqual([W.play, W.retry, W.driveOn, W.stop, W.noMedal, W.newBest, W.go, W.hold], ['Play', 'Retry', 'Drive on', 'Stop', 'No medal this time', 'NEW BEST', 'GO!', 'Hold X to stop']);
  assert.deepEqual([W.keys.play, W.keys.retry, W.keys.driveOn, W.keys.snap], [['Y', 'X'], ['Y', 'A'], ['X', 'B'], ['K', null]]);
  const V = PLAYGROUND_VIEW, B = V.beam;
  assert.deepEqual([V.columnH, B.radius, B.segments, B.near, B.far, B.perM, B.min, B.gone, B.power, B.marker.opacity, B.marker.wide, B.target.colour, B.target.opacity, B.target.wide],
    [70, 1.5, 24, 14, 45, 150, 1, 0.01, 1.3, 0.75, 6, '#ffb52e', 0.95, 5]);
  assert.deepEqual([V.ring.inner, V.ring.outer, V.ring.segments, V.ring.lift, V.ring.opacity, V.showM, V.ring.pulse.base, V.ring.pulse.swing, V.ring.pulse.rate], [4.2, 5.4, 48, 0.12, 0.8, 2600, 0.55, 0.3, 3]);
  assert.deepEqual([V.badge.centre, V.badge.up, V.badge.min, V.badge.max, V.badge.perM, V.badge.aspect, V.badge.risePerM, V.badge.riseMax, V.badge.air, V.badge.near],
    [[0.16, 0], 5, 5, 60, 0.045, 3.2, 0.02, 40, 40, 300]);
  assert.deepEqual([V.target.colour, V.target.ringOpacity, V.target.lift, V.target.pulse.base, V.target.pulse.swing, V.target.pulse.rate], ['#ffd36b', 0.9, 0.15, 0.6, 0.35, 6]);
  assert.ok(ours.includes('const rec = bests.record(c.id, out.result, host.wall?.() ?? 0);'));
  // (the core's put-away, as index.js keeps it: one each drive, framed each tick before the race check, and the same puts)
  for (const line of ['let aside = createPutAway(list, RULES.rearm);', "aside.frame(me, g.mode === 'intro');", "function finishResult() { clearCard(); phase = 'free'; aside.put(current?.id); current = null; }",
    "function quit() { if (phase === 'run' || phase === 'count') { aside.put(current.id); drop(); } }", 'if (best && best.id !== aside.id() && offersAt(',
    "else { aside.put(null); phase = 'free'; current = null; clearCard(); }", 'aside = createPutAway(list, RULES.rearm);']) assert.ok(ours.includes(line), line);
});

test("the green bike lanes are still wear.mjs greenLaneMaterial over index.js greenMesh, as green-lane.mjs bakes it, and the street repairs' lines still paintMesh's worn paint", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const wear = read('waterfront/street-repairs/wear.mjs'), index = read('waterfront/street-repairs/index.js');
  const bake = read('visionos/tools/green-lane.mjs'), capture = read('visionos/tools/capture-scenery.mjs');
  const tool = read('visionos/tools/capture-road-paint.mjs'), exporter = read('visionos/tools/export-scene.mjs');
  // (green-lane.mjs greenTexel runs the shader line by line)
  const shader = wear.slice(wear.indexOf('export function greenLaneMaterial'), wear.indexOf('export function settsMaterial'));
  for (const line of [
    "const m = new T.MeshStandardMaterial({ name: 'fc:bike-lane-green-worn', vertexColors: true, side: T.DoubleSide, forceSinglePass: true, transparent: true,",
    'roughness: 0.78, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });',
    'vec2 w = vSrWorld.xz;',
    'float x = vSrUv.x, hw = max(vSrHalf.x, .05);',
    'float far = smoothstep(.01, .08, length(fwidth(w)));',
    'float q = (abs(x) - .42 * hw) / (.16 * hw); float wheel = exp(-q * q);',
    'float grain = srNoise(w * 6.1) * .6 + srNoise(w * 1.3 + 3.) * .4;',
    'float scuff = wheel * (.55 + .45 * srNoise(w * .7 + 11.));',
    'vec3 asphalt = vec3(.075, .075, .08);',
    'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.3, 1.12, 1.22) + .04, scuff * .85);',
    'float bare = smoothstep(.32, .62, scuff * grain + .18 * srNoise(w * 13.));',
    'diffuseColor.rgb = mix(diffuseColor.rgb, asphalt, bare * .85 * (1. - far * .6));',
    'float kerb = smoothstep(.35 * hw, hw, x);',
    'float drain = smoothstep(.6, .9, srNoise(vec2(w.x + w.y, 0.) * .045));',
    'diffuseColor.rgb *= 1. - kerb * (.22 + .35 * drain) * (.6 + .4 * srNoise(w * 2.2));',
    'diffuseColor.rgb *= .9 + .18 * srNoise(w * .31 + 5.) + .06 * (grain - .5);',
    'float edge = hw - abs(x);',
    'float chip = srNoise(w * 9.) * .07 + srNoise(w * 2.7) * .05;',
    'float aa = max(fwidth(edge), 1e-4);',
    'float keep = smoothstep(chip - aa, chip + aa, edge);',
    'keep = mix(keep, smoothstep(0., .02, edge), far);',
    'diffuseColor.a *= keep * mix(.95, .9, bare);',
  ]) assert.ok(shader.includes(line), `wear.mjs greenLaneMaterial: ${line}`);
  // (five changes to the colour and its alpha, and no sixth: a new term would be a new look)
  assert.equal((shader.match(/diffuseColor\.(rgb|a) \*?=/g) ?? []).length, 5);
  for (const line of [
    "white: new T.Color('#eceada'), green: new T.Color(LANE_GREEN), red: new T.Color('#b0302a'),",
    'for (const [t, side] of [[0, -1], [0, 1], [1, 1], [1, -1]]) {',
    'xyz.push(x, ground(x, z) + lift, z); rgb.push(c.r, c.g, c.b); uv.push(w * side, len * t - mid); half.push(w, mid);',
    'group.add(greenMesh(paintGeometry(green, [], road)));',
    "mesh.name = 'Embarcadero and Don Chee green bike lanes'; mesh.receiveShadow = true; mesh.renderOrder = 1;",
    "const material = wearPaint(new T.MeshStandardMaterial({ name: 'fc:lane-paint', vertexColors: true, side: T.DoubleSide, transparent: true, opacity: 0.94,",
    'roughness: 0.72, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), { centred: true, wear: 0.18, spread: 0.22 });',
    "const lines = paintMesh(lineGeo, 'Embarcadero bike lines, buffer hatch and stencils, Don Chee arrows, Pier 35 crosswalk and stop line, red kerbs');",
  ]) assert.ok(index.includes(line), `index.js: ${line}`);
  assert.ok(wear.includes("export const LANE_GREEN = '#4f9a5a';"), 'the green (green-lane.mjs and the exporter take it from wear.mjs)');
  for (const line of [
    'const k = (Math.abs(x) - 0.42 * hw) / (0.16 * hw), wheel = Math.exp(-k * k);',
    'rgb = rgb.map((c, i) => mix(c, asphalt[i], bare * 0.85 * (1 - far * 0.6)));',
    'const drain = smoothstep(0.6, 0.9, srNoise((wx + wz) * 0.045, 0));',
    'const keep = mix(smoothstep(chip - aa, chip + aa, edge), smoothstep(0, 0.02, edge), far);',
    "export const GREEN_MATERIAL = 'fc:bike-lane-green-worn';",
  ]) assert.ok(bake.includes(line), `green-lane.mjs: ${line}`);
  assert.ok(tool.includes('repairs: Object.freeze({ wear: 0.18, spread: 0.22, opacity: 0.94, cellM: 1 }),'), "capture-road-paint.mjs: paintMesh's wear");
  assert.ok(exporter.includes("const worn = wornPaintPart(positions, indices, PAINT_WEAR.repairs);"), 'the exporter wears the lines as PAINT_WEAR.repairs');
  assert.ok(exporter.includes("if (worn.part.indices.length) list.push({ material: paintMaterial(id, rgb, 'repairs'), ...worn.part });"), 'the exporter wears the lines as PAINT_WEAR.repairs');
  assert.ok(capture.includes("if (/^fc:(bike-lane-green-worn|lane-paint)$/.test(o.material?.name ?? '')) return false;"), 'the scenery capture leaves the green and the lines out');
});

test("the rest of the game's lane paint is still worn as the route's stripes, by the modules gameLanePaint runs, and the capture still leaves it all out", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const markings = read('waterfront/markings.js'), fixes = read('waterfront/street-fixes/index.js'), marina = read('waterfront/marina-boulevard/index.js');
  const exporter = read('visionos/tools/export-scene.mjs'), capture = read('visionos/tools/capture-scenery.mjs');
  // (every fc:lane-paint in the game: four makers, each worn as PAINT_WEAR.stripes; a fifth would be
  // paint the exporter does not make, and the capture would drop it unseen)
  const makers = ['waterfront/markings.js', 'waterfront/street-repairs/index.js', 'waterfront/marina-boulevard/index.js', 'waterfront/street-fixes/index.js'];
  const all = [markings, read('waterfront/street-repairs/index.js'), marina, fixes];
  all.forEach((src, k) => assert.equal((src.match(/name: ?'fc:lane-paint'/g) ?? []).length, 1, `${makers[k]}: one lane paint`));
  for (const [src, where] of [[fixes, 'street-fixes'], [marina, 'marina-boulevard']]) {
    const at = src.indexOf("name: 'fc:lane-paint'"), tail = src.slice(at, at + 400).replace(/0\./g, '.');
    assert.ok(tail.includes('transparent: true, opacity: .92,'), `${where}: the stripes' opacity`);
    assert.ok(tail.includes('roughness: .7, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), { centred: true, wear: .2, spread: .22 });'), `${where}: the stripes' wear`);
  }
  assert.ok(markings.includes("mesh.name='Neighborhood lane markings';scene.add(mesh);active.set(id,mesh);"), 'markings.js: the side streets\' cells');
  assert.ok(markings.includes('const size=250, cells=new Map(), active=new Map(), material=paintMaterial();'), 'markings.js: the side streets worn as the route');
  assert.ok(fixes.includes("const bike = paintMesh(bikeLaneStripes(kerb), drawn, CURB_BASE_LIFT - 0.012, 'The Embarcadero bike lane at 1800 Montgomery');"), 'street-fixes: the bike lane');
  assert.ok(fixes.includes("const crossing = paintMesh(paint, road, PIER39_CROSSING.lift, 'Pier 39 crossing and lane lines');"), 'street-fixes: the Pier 39 crossing');
  assert.ok(marina.includes("mesh.name = 'Marina Boulevard lane paint'; mesh.receiveShadow = true;"), 'marina-boulevard: its paint');
  for (const line of [
    "for (const name of ['Neighborhood lane markings', 'The Embarcadero bike lane at 1800 Montgomery', 'Pier 39 crossing and lane lines', 'Marina Boulevard lane paint'])",
    "for (const p of alongWays([...core.ways, ...trialWays(core, slice)], 100)) update({ x: p.x, z: p.z });",
    "const fixes = addStreetFixes(new Group(), { world: core.world, roads: slice.roads, routeCurbs: core.curbs, stream: makeSideCurbs(slice, core.world, core.route), footSurfaces: null, forecourt: core.forecourt });",
    "createMarinaBoulevard(marina, core.world, { quality: 'low' });",
    "for (const mesh of others) paintByLook(mesh.geometry, laneLook, looks, near);",
  ]) assert.ok(exporter.includes(line), `export-scene.mjs: ${line}`);
  assert.ok(capture.includes("if (/^fc:(bike-lane-green-worn|lane-paint)$/.test(o.material?.name ?? '')) return false;"), 'the scenery capture leaves every worn paint out');
});

test("the game still hides a DataSF building by collapsing its range in the tile's mesh, as the scenery capture reads it, and still hides Hillstone's", () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const streamer = read('src/render/tile-streamer.ts'), city = read('waterfront/city.js'), capture = read('visionos/tools/capture-scenery.mjs');
  const exporter = read('visionos/tools/export-scene.mjs');
  // (capture-scenery.mjs pageHiddenBuildings: a range of userData.fcBuildings whose indices are all one)
  for (const line of [
    'const ranges = g.userData.fcBuildings as Array<[string, number, number]> | undefined;',
    'if (!this.hiddenBuildings.has(id) || rec.hidden.has(id)) continue;',
    'const v = arr[first] ?? 0;',
    'for (let i = first; i < first + count && i < arr.length; i++) arr[i] = v;',
  ]) assert.ok(streamer.includes(line), `tile-streamer.ts applyHidden: ${line}`);
  // (One Market's records too, city/one-market.mjs: the page hides them as it hides the rest, and the capture reads what it hid)
  assert.ok(city.includes('const landmarkSources = [...(options.replacedBuildings ?? []), ...exhibitionBuildings, ...RINCON_RESTAURANTS,...oldMiraSite, unionIronWorksParcel, audiffredParcel, hillstoneParcel, ...hillstoneCanopies, ...ONE_MARKET_RECORDS];'), 'city.js: the sites it draws its own models on');
  assert.ok(city.includes('hide([...landmarkSources.map(record => record.id),powerhouseId]);'), 'city.js: hides them');
  for (const line of [
    'const g = o.geometry, ranges = g?.userData?.fcBuildings;',
    'for (let i = first + 1; one && i < first + count && i < arr.length; i++) one = arr[i] === arr[first];',
    'c.hiddenBuildings = await page.evaluate(pageHiddenBuildings);',
  ]) assert.ok(capture.includes(line), `capture-scenery.mjs: ${line}`);
  assert.ok(exporter.includes('if (replaced.has(id) || gameModels.ids.has(id)) hidden.add(i / 3); }'), 'export-scene.mjs: the city leaves them out');
});

test("the game's far double yellow is still city-air's ROAD_AIR on the tile roads' shader, with road-air.mjs's numbers", async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const shaders = read('waterfront/city-air/shaders.js'), surface = read('waterfront/city/surface.js'), exporter = read('visionos/tools/export-scene.mjs');
  const { AIR_YELLOW: Y } = await import('../tools/road-air.mjs');
  const f = (v) => v.toFixed(2).replace(/^(-?)0\./, '$10.');
  for (const line of [
    `float widthM = abs( det ) > 1e-9 ? clamp( length( ( dpx * duy.y - dpy * dux.y ) / det ), ${Y.clampM[0].toFixed(1)}, ${Y.clampM[1].toFixed(1)} ) : 12.0;`,
    'float acrossM = ( ruv.x - 0.5 ) * widthM;',
    `float fm = max( fwidth( acrossM ), ${f(Y.filterM)} );`,
    `float lane = step( ${Y.width[0]}, widthM ) * ( 1.0 - step( ${Y.width[1]}, widthM ) ) * step( ${Y.alongFrom.toFixed(1)}, ruv.y );`,
    `yellow += clamp( ( min( ${f(Y.lines[0][1])}, acrossM + 0.5 * fm ) - max( ${f(Y.lines[0][0])}, acrossM - 0.5 * fm ) ) / fm, 0.0, 1.0 );`,
    `yellow += clamp( ( min( ${f(Y.lines[1][1])}, acrossM + 0.5 * fm ) - max( ${f(Y.lines[1][0])}, acrossM - 0.5 * fm ) ) / fm, 0.0, 1.0 );`,
    `yellow *= lane * smoothstep( ${f(Y.px[0]).replace(/0$/, '')}, ${f(Y.px[1])}, px ) * ${f(Y.strength)};`,
    `diffuseColor.rgb = mix( diffuseColor.rgb, vec3( ${Y.colour.map(f).join(', ')} ), clamp( yellow, 0.0, 1.0 ) );`,
    'float px = max( length( dFdx( vFcWorld.xz ) ), length( dFdy( vFcWorld.xz ) ) );',
    "for (const m of [shared?.roadUv]) if (wrap(m, 'wf:air-road:v2', patchRoadAir)) done.push(m.name);",
    // (only two-way collectors and arterials: road-air.mjs's collectorRed and twoWay, the exporter's markOneWay)
    'lane *= step( vColor.r, ${((COLLECTOR_RED + 0.5) / 255).toFixed(5)} ) * step( 0.99, vColor.a );',
    "import { COLLECTOR_RED } from './center-line.mjs';",
  ]) assert.ok(shaders.includes(line), `city-air/shaders.js: ${line}`);
  assert.equal(Y.collectorRed, 12); assert.equal(Y.twoWay, 0.99);
  assert.ok(read('waterfront/city.js').includes('if (o.material === shared.roadUv) markOneWay(o.geometry, o.matrixWorld, oneWay);') && read('waterfront/city.js').includes('const oneWay = oneWayIndex(options.roads?.edges ?? []);'), 'city.js marks the one-way collectors');
  for (const line of ['const oneWay = oneWayIndex(slice.roads.edges);', 'return [r, Math.round(r * 255) === COLLECTOR_RED && oneWay.at(m.pos[v * 3], m.pos[v * 3 + 2], m.uv[v * 2]) ? 0 : a];']) assert.ok(exporter.includes(line), `export-scene.mjs: ${line}`);
  // (the waterfront keeps the uv roads' width measure but cuts their own dashes: nothing else of the paint)
  assert.ok(surface.includes("export const ROAD_PAINT = Object.freeze(['line * dash * ( 1.0 - far )', 'kerb * 0.85']);"), 'city/surface.js: the road shader\'s own paint stays cut');
  for (const line of [
    "if (m.uv) geo.setAttribute('uv', new BufferAttribute(Float32Array.from(m.uv), 2));",
    'const m = t.roads?.ribbons ?? (t.roads?.uv ? t.roads : null); if (!m) continue;',
    "const air = byChunk('air', [strip], (x, z) => drawnTiles.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`));",
  ]) assert.ok(exporter.includes(line), `export-scene.mjs: ${line}`);
});

test("the game's far asphalt is still darkened by city-air's ROAD_AIR on the uv roads, as road-air.mjs bakes it into the road picture's levels", async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const shaders = read('waterfront/city-air/shaders.js'), exporter = read('visionos/tools/export-scene.mjs');
  const builder = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/FCMeshRealityKit.swift');
  const { AIR_DARK: D, ROAD_ANISOTROPY } = await import('../tools/road-air.mjs');
  const f = (v) => v.toFixed(2).replace(/^(-?)0\./, '$10.');
  for (const line of [
    'float px = max( length( dFdx( vFcWorld.xz ) ), length( dFdy( vFcWorld.xz ) ) );',
    `float airK = smoothstep( ${f(D.px[0])}, ${f(D.px[1])}, px );`,
    'float lum = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );',
    `float asphalt = 1.0 - smoothstep( ${f(D.lum[0]).replace(/0$/, '')}, ${f(D.lum[1])}, lum );`,
    `diffuseColor.rgb *= 1.0 - ${f(D.strength)} * airK * asphalt;`,
    "for (const m of [shared?.roadUv]) if (wrap(m, 'wf:air-road:v2', patchRoadAir)) done.push(m.name);",
  ]) assert.ok(shaders.includes(line), `city-air/shaders.js: ${line}`);
  // (the uv ribbons alone take the darker levels; the anisotropy they were made for is the one the app reads roads with)
  for (const line of [
    "const air = name === 'roads' && Boolean(m.ribbons || m.uv), byMat = new Map();",
    "const mat = air && asphaltWeight(roadK.centres[j]) >= 0.999 ? matRoadAir(j) : matRoad(j);",
  ]) assert.ok(exporter.includes(line), `export-scene.mjs: ${line}`);
  assert.ok(builder.includes(`public var anisotropy = ${ROAD_ANISOTROPY}`), 'FCMeshRealityKit.swift: the roads\' anisotropy');
  assert.ok(builder.includes('sampler.maxAnisotropy = m.anisotropy ?? (opacity && !mips.isEmpty ? 1 : options.anisotropy)'), 'FCMeshRealityKit.swift: a colour picture\'s own levels read with it');
  assert.ok(builder.includes('pbr.baseColor = .init(tint: tint, texture: try texture(m.baseTex, .color, mips: m.baseMips ?? []))'), 'FCMeshRealityKit.swift: the colour picture\'s own levels');
});

test("the game's land round the bay is still placed by landforms.js's vertex shader with atmosphere.js's fit, as far-land.mjs and the app's FarLandFit place it, on the game's round water", async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const land = read('waterfront/art/landforms.js'), atmosphere = read('waterfront/atmosphere.js'), water = read('waterfront/art/water.js');
  const look = read('waterfront/look/index.js'), main = read('waterfront/main.js');
  const swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/FarLand.swift');
  const assembly = read('visionos/FogCityVision/Sources/SceneAssembly.swift'), view = read('visionos/FogCityVision/Sources/FarLandView.swift');
  const { LAND_FIT } = await import('../tools/far-land.mjs');
  const { SHADER_EDITS } = await import('../tools/capture-landforms.mjs');
  // the vertex shader's placing, line for line (far-land.mjs placeLand and FarLand.swift place mirror it)
  for (const line of [
    'vec3 rel = position - cameraPosition;',
    'float dh = length(rel.xz);',
    'rel.y -= dh * dh / (2.0 * uLandFit.z);',
    'float a = uLandFit.y - uLandFit.x;',
    'float dc = dh > uLandFit.x ? uLandFit.x + a * (1.0 - exp(-(dh - uLandFit.x) / a)) : dh;',
    'gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + rel * (dc / max(dh, 1e-3)), 1.0);',
    'uLandFit: { value: new T.Vector4(8500, 13300, EARTH_EFFECTIVE_RADIUS, 0) },',
  ]) assert.ok(land.includes(line), `landforms.js: ${line}`);
  for (const [from] of Object.values(SHADER_EDITS)) assert.ok(land.includes(from), `capture-landforms.mjs edits: ${from}`);
  // atmosphere.js update: the water's disc and the land's reach as shares of the camera's far plane
  for (const line of [
    `const radius = Math.min(far * ${LAND_FIT.water}, 30000);`,
    'water.mesh.scale.set(radius, 1, radius);',
    `const maxR = far * ${LAND_FIT.land};`,
    `land.uniforms.uLandFit.value.x = maxR * ${LAND_FIT.knee};`,
    'land.uniforms.uLandFit.value.y = maxR;',
  ]) assert.ok(atmosphere.includes(line), `atmosphere.js: ${line}`);
  // the water a disc of rings, 128 corners round (the app's bay with the land and its far bay: WaterDisc)
  for (const line of [
    'export function waterDisc(rings = [.0012, .012, .11, 1], around = 128) {',
    'for (const r of rings) for (let i = 0; i < around; i++) { const a = i / around * Math.PI * 2; position.push(r * Math.cos(a), 0, -r * Math.sin(a)); }',
    'if (!k) index.push(0, a, b); else index.push(a - around, a, b, a - around, b, b - around);',
    'const geometry = waterDisc();',
  ]) assert.ok(water.includes(line), `art/water.js: ${line}`);
  const disc = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/WaterDisc.swift');
  for (const line of [
    'public static let rings: [Float] = [0.0012, 0.012, 0.11, 1]',
    'out.append(SIMD2<Float>(r * radius * cos(a), -r * radius * sin(a)))',
    'out.append(contentsOf: [a - n, a, b, a - n, b, b - n])',
  ]) assert.ok(disc.includes(line), `WaterDisc.swift: ${line}`);
  assert.ok(assembly.includes('static func disc(radius: Float, sides: Int = 128) throws -> MeshResource {') && assembly.includes('for c in WaterDisc.corners(radius: radius, around: sides) {'), 'SceneAssembly.swift: the game\'s rings');
  // the look's day over the presets before the atmosphere is made, and the weather's haze on the fog (capture-landforms pageSetup)
  assert.ok(look.includes('const day = applyDay(PRESETS, s.day, { time: timeFromParams(query), dayOfYear });'), 'look/index.js: applyDay');
  assert.ok(look.includes('fog.density = fogWritten = fogBase * w.haze;'), 'look/index.js: the haze');
  assert.ok(main.indexOf('const sceneLook = createLook(') >= 0 && main.indexOf('const sceneLook = createLook(') < main.indexOf('const sky = await pieces((fullSky?.atmosphereSteps ?? createLowSky)(scene'), 'main.js: the look made before the atmosphere');
  // the Swift mirror of the placing and of the fit
  for (const line of [
    'var rel = p - eye',
    'let dh = (rel.x * rel.x + rel.z * rel.z).squareRoot()',
    'rel.y -= dh * dh / (2 * earthRadius)',
    'let a = maxR - knee',
    'let dc = dh > knee ? knee + a * (1 - Foundation.exp(-(dh - knee) / a)) : dh',
    'return eye + rel * (dc / Swift.max(dh, 1e-3))',
    'let far = skyRadius * Float(fit.skyShare) / Float(fit.water)',
    'let maxR = far * Float(fit.land)',
    'waterRadius = far * Float(fit.water)',
    'knee = maxR * Float(fit.knee)',
  ]) assert.ok(swift.includes(line), `FarLand.swift: ${line}`);
  assert.ok(view.includes('let q = fit.place(points[i], eye: eye, curved: curved)'), 'FarLandView.swift places every vertex with FarLandFit');
});

test("the game's far city is still the far layer city.js starts with its trims and edits, picked by the street skyline and masked under its tiles, as capture-far-city.mjs draws it and the app picks it", async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const city = read('waterfront/city.js'), layer = read('src/render/far-layer.ts'), selection = read('src/render/far-selection.ts');
  const farShader = read('waterfront/far-city/shader.js'), chunk = (name) => read(`node_modules/three/src/renderers/shaders/ShaderChunk/${name}.glsl.js`);
  const swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/FarLand.swift'), session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const view = read('visionos/FogCityVision/Sources/FarLandView.swift');
  const { SHADER_EDITS } = await import('../tools/capture-far-city.mjs');
  // city.js farLayer, made as the city starts since Dec 31 (its program asked for early, issue 919) and taken up by startFar:
  // the cells' tint and trims, then the waterfront's edits on the far material (the capture reads the cells' geometry and
  // material off the running page, after all of them)
  const start = city.indexOf('const farLayer = (() => {');
  assert.ok(start > 0 && city.indexOf('const startFar = () => {\n    far = farLayer;\n    farCity.load();', start) > start, 'city.js: farLayer, then startFar takes it');
  const wiring = [
    'tint: (geo, m, onLattice) => { tintParks(geo, m, parks, onLattice); markParkTerrain(geo, m, onLattice); cover.tintFar(geo, m, onLattice); farCity.tint(geo, m); },',
    'const west = shortenPowerhouseHull(geo,m);',
    'const hulls = filterLandmarkHulls(west??geo, m, landmarkSources)??west;',
    'const terrain = omitMarinProxy(hulls ?? geo, m);',
    'projectParkOverview(far.material);',
    'installFarCover(far.material);',
    'air.installFar(far.material);',
    'farCity.install(far.material);',
    'openWharfWater(far.material);',
    'far = farLayer;',
  ];
  let at = start;
  for (const line of wiring) { const i = city.indexOf(line, at); assert.ok(i > 0, `city.js startFar: ${line}`); at = i; }
  // the lines the capture's shader edits replace: three's own chunks, the far city's normal, the tile mask
  assert.ok(chunk('lights_fragment_begin').includes(SHADER_EDITS.view[0]), 'three lights_fragment_begin: the view direction');
  assert.ok(chunk('project_vertex').includes(SHADER_EDITS.place[0]), 'three project_vertex: gl_Position');
  assert.ok(chunk('normal_fragment_begin').includes(SHADER_EDITS.flat[0]), 'three normal_fragment_begin: the flat normal');
  assert.ok(farShader.includes(SHADER_EDITS.farNormal[0]), 'far-city/shader.js: its normal from the screen');
  assert.ok(layer.includes(SHADER_EDITS.mask[0]), 'far-layer.ts FAR_DISCARD: the tile mask');
  // the skyline's picking (FarCellSelection mirrors it) and the layer's keeping of what it picked
  for (const line of [
    'const dx = Math.max(Math.min(b[0], b[2]) - x, x - Math.max(b[0], b[2]), 0);',
    'const dz = Math.max(Math.min(b[1], b[3]) - z, z - Math.max(b[1], b[3]), 0);',
    '.filter(entry => entry.distance <= radius)',
    '.sort((a, b) => a.distance - b.distance || a.cell.id.localeCompare(b.cell.id))',
    '.slice(0, maxCells).map(entry => entry.cell);',
  ]) assert.ok(selection.includes(line), `far-selection.ts: ${line}`);
  for (const line of [
    'budget ? retain ? budget.retainRadius : budget.radius : Infinity, budget?.maxCells);',
    'const keep = new Set(this.wanted(true).map(cell => cell.id));',
    'this.cells = ((opts.manifest as Manifest & { far?: FarCell[] }).far ?? []).filter((c) => typeof c.glb === "string");',
  ]) assert.ok(layer.includes(line), `far-layer.ts: ${line}`);
  for (const line of [
    'let dx = Swift.max(Swift.min(b[0], b[2]) - x, x - Swift.max(b[0], b[2]), 0)',
    'let dz = Swift.max(Swift.min(b[1], b[3]) - z, z - Swift.max(b[1], b[3]), 0)',
    'near.sort { (a: Picked, b: Picked) -> Bool in a.d != b.d ? a.d < b.d : a.id < b.id }',
    'let keep = Set(Self.select(cells, x: x, z: z, radius: budget.retainRadius, maxCells: budget.maxCells))',
    'shown = shown.intersection(keep).union(Self.select(cells, x: x, z: z, radius: budget.radius, maxCells: budget.maxCells))',
  ]) assert.ok(swift.includes(line), `FarLand.swift: ${line}`);
  // (the app's far city placed without the Earth's curve, and a piece on a course square only while that square is not drawn)
  assert.ok(view.includes('let curved = mass.curved') && view.includes('let curved = record.curve ?? true'), 'FarLandView.swift: the far city uncurved, as its record says');
  assert.ok(session.includes('farCity?.update(eye: e, drawnSquares: cityStream == nil ? nil : drawnSquares)'), 'DriveSession.swift: the far city told which squares are drawn');
  // (the landmarks seen from past the knee placed with the same fit, without the curve: the game's landmarks have none)
  const models = read('visionos/FogCityVision/Sources/FarModelView.swift');
  assert.ok(models.includes('let q = fit.place(points[i], eye: eye, curved: false)'), 'FarModelView.swift: landmarks placed as the far city is');
  assert.ok(session.includes('fit.placesModel(reaching: Float(far))'), 'DriveSession.swift: which landmarks are placed');
});

test("the game still grows its ground cover as ground-cover.mjs runs it, and draws it with the fcGroundCover capture-ground-cover.mjs reads out", async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const city = read('waterfront/city.js'), main = read('waterfront/main.js'), streamer = read('src/render/tile-streamer.ts');
  const cover = read('waterfront/city/ground-cover.js'), layout = read('visionos/tools/ground-cover.mjs'), exporter = read('visionos/tools/export-scene.mjs');
  const { COVER_EDITS } = await import('../tools/capture-ground-cover.mjs');
  // city.js: the near ground material's cover, the cover made from the roads and buildings main.js hands
  // it, and the tint on each tile's ground (the parks' green, then the cover's)
  for (const line of [
    'installNearCover(shared.ground);',
    'const cover = createGroundCover({ roads: options.roads, cells: options.buildingCells });',
    // (since Dec 24 the cover's tint in steps after the parks', as one tile's ground is streamed: the same colours)
    'tintGround: (geo, m) => { if (parks.length) tintParks(geo, m, parks); },',
    'tintSteps: (geo, m) => cover.tintNearSteps(geo, m),',
  ]) assert.ok(city.includes(line), `city.js: ${line}`);
  assert.ok(cover.includes('const tintNear = (geo, matrixWorld) => runSteps(tintNearSteps(geo, matrixWorld));'), 'ground-cover.js: tintNear runs the steps');
  assert.ok(streamer.includes('if (isGround && this.opts.tintSteps) yield* this.opts.tintSteps(geo, mesh.matrixWorld);'), 'tile-streamer.ts: the steps after the tint');
  // (since the start menu loads the game behind it: load-time/start-world.mjs openWorld, world.mjs loadWorld)
  assert.ok(main.includes('const worldLoad = (ahead?.world.catch(() => openWorld({ params })) ?? openWorld({ openingPack, extras, params, run: wholeCity, pace: own.pace })') && read('waterfront/load-time/start-world.mjs').includes('export const openWorld = ({ openingPack = null, extras = null, params, run, pace }) => loadWorld(fetch, openingPack, extras?.tables,')
    && /const \[fullSky, \{ world, gates, roads,[^\n]*\] =\n\s*await Promise\.all\(\[skyLoad, worldLoad,/.test(main), 'main.js: roads from loadWorld');
  // (since Dec 30 also packTile: a tile from the street pack in memory, the same tile as its own file)
  assert.ok(main.includes('streetJson, packTile, roads, clearTreeSite, buildingCells: world.cells, intersections,'), 'main.js: the city\'s roads and building cells');
  // the streamer drops a tile ground's triangles on the water, then tints it (ground-cover.mjs in that order)
  assert.ok(/dropWaterTriangles\(geo, mesh\.matrixWorld\);\n\s*this\.opts\.tintGround\?\.\(geo, mesh\.matrixWorld\);/.test(streamer), 'tile-streamer.ts: drop, then tint');
  assert.ok(/dropped \+= dropWaterTriangles\(geo, new Matrix4\(\)\);\n[^\n]*\n\s*if \(parks\.length\) parked \+= tintParks\(geo, new Matrix4\(\), parks\);\n\s*cover\.tintNear\(geo, new Matrix4\(\)\);/.test(layout), 'ground-cover.mjs: drop, then tint');
  // (the parks from the districts layer the manifest names, as city.js reads them)
  assert.ok(city.includes("const districtFile = TILE_DIR + (manifest.layers?.districts ?? 'districts.json');") && city.includes('const parks = parkShapes(districts);'), 'city.js: the park districts');
  assert.ok(layout.includes("const parks = parkShapes(JSON.parse(read(manifest.layers?.districts ?? 'districts.json')));"), 'ground-cover.mjs: the park districts');
  assert.ok(layout.includes('const cover = createGroundCover({ roads: loaded.roads, cells: loaded.world.cells });'), 'ground-cover.mjs: the game\'s roads and cells');
  // the capture's edits read out of the game's own shader text, each once
  for (const [name, [from]] of Object.entries(COVER_EDITS)) assert.equal(cover.split(from).length - 1, 1, `ground-cover.js: ${name}: ${from}`);
  // (the cover from the ground's colour, and its frayed line on the ramp, as ground-cover.spec-node.mjs measures the amount picture by)
  for (const line of [
    'float cover = smoothstep( 0.22, 0.42, chroma ) * smoothstep( 0.0, 0.02, albedo.g - max( albedo.r, albedo.b ) );',
    'float mixed = cover * ( 1.0 - cover ) * 4.0;',
    'float edge = smoothstep( 0.5 - soft, 0.5 + soft, cover + fray );',
    'cover = mix( cover, edge, min( 1.0, mixed * 3.0 ) );',
  ]) assert.equal(cover.split(line).length - 1, 1, `ground-cover.js: ${line}`);
  assert.ok(exporter.includes('clipUnderPaint(coverPart(t.ground, cover, coverPlan), groundPaint);'), 'export-scene.mjs: the cover over each tile\'s ground, but under the game\'s paints');
});

test('the game still lays its photographed coastal ground as ground.js and main.js have it, drawn with the shader capture-coastal-ground.mjs reads out', async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const ground = read('waterfront/landscape/ground.js'), shader = read('waterfront/landscape/coastal-shader.mjs'), main = read('waterfront/main.js');
  const tool = read('visionos/tools/capture-coastal-ground.mjs'), exporter = read('visionos/tools/export-scene.mjs');
  const { COASTAL_EDITS, SITE_FILES, SITE_LIFT, SITE_LOAD_M } = await import('../tools/capture-coastal-ground.mjs');
  // ground.js: the sites (and their files: SITE_FILES), each a 10 m lattice 4.5 cm over the ground main.js hands it,
  // with its photograph and the game's coastal material, blended over the ground without writing depth
  for (const line of [
    "import coastal from './surfaces.json' with { type: 'json' };",
    "import upperFort from './fort-mason/upper-surfaces.json' with {type:'json'};",
    "import fortMason from './fort-mason/surfaces.json' with { type: 'json' };",
    "import campus from './washington-campus.json' with {type:'json'};",
    'const surfaces = [...coastal, ...upperFort, ...fortMason, campus];',
    "const photos = { west, marina, 'washington-campus':campusPhoto, 'upper-fort-mason':upperPhoto, 'great-meadow': meadow };",
    // (since Dec 30 the lattice of patch.mjs: 10 m cells, a cell beside a street cut into the ground laid in 2.5 m parts)
    "import { patchSteps, patchTop } from './patch.mjs';",
    'const { xyz, uv, turf, sand, indices } = yield* patchSteps(bounds, height, (x, z) => [',
    'map: texture, roughness: 1, metalness: 0,',
    'transparent: true, depthWrite: false, alphaTest: 0.015, polygonOffset: true, polygonOffsetFactor: -1,',
    "mat.customProgramCacheKey = () => 'coastal-ground:v8';",
    'patchCoastalGround(shader);',
    // (since Dec 24 a lawn is made in steps once its photograph has come: the same mesh)
    'const mesh = new T.Mesh(yield* groundPatchSteps(site.spec, ground), material(texture, turf));',
    "mesh.name = 'Coastal ground ' + site.spec.id;",
    'site.mesh = mesh;',
  ]) assert.ok(ground.includes(line), `ground.js: ${line}`);
  {
    const patch = read('waterfront/landscape/patch.mjs');
    for (const line of [
      `export const PATCH_CELL = 10, PATCH_LIFT = ${SITE_LIFT}, PATCH_PARTS = 4;`,
      'const FLAT = 0.03;',
      'if (Number.isNaN(kept[k])) kept[k] = height(left + a * PART, near + b * PART) + PATCH_LIFT;',
      'xyz.push(x, y, z); uv.push((x - x0) / (x1 - x0), 1 - (z - z0) / (z1 - z0)); turf.push(t); sand.push(s);',
      'if (!inParts(ix, iz)) { indices.push(a, c, b, b, c, d); continue; }',
      'for (let j = 0; j < PATCH_PARTS; j++) for (let i = 0; i < PATCH_PARTS; i++) indices.push(point(i, j), point(i, j + 1), point(i + 1, j), point(i + 1, j), point(i, j + 1), point(i + 1, j + 1));',
    ]) assert.ok(patch.includes(line), `patch.mjs: ${line}`);
  }
  assert.deepEqual(SITE_FILES, ['waterfront/landscape/surfaces.json', 'waterfront/landscape/fort-mason/upper-surfaces.json', 'waterfront/landscape/fort-mason/surfaces.json', 'waterfront/landscape/washington-campus.json']);
  assert.ok(main.includes('const groundCover = createCoastalGround(scene, (x,z)=>pierCut(x,z)||harborGrade.model.bankAt(x,z) ? harborGrade.drawnGround(x,z) : ground(x,z), renderer, bikeTrail.clearance);'), 'main.js: the coastal ground on the drawn ground');
  assert.ok(main.includes('groundCover.update(sceneryViewer,camera.position.y);'), 'main.js: the sites met round the viewer');
  // a site loads only within SITE_LOAD_M of the viewer, so the capture skips any site that far from the drive's streets
  assert.ok(ground.includes(`if (distance > ${SITE_LOAD_M} || site.loading || !photos[site.spec.id]) continue;`), 'ground.js: a site loads within SITE_LOAD_M of the viewer');
  // the capture's edits read out of the game's own shader text, each once; the capture draws the game's own mesh by its name
  for (const [name, [from]] of Object.entries(COASTAL_EDITS)) assert.equal(shader.split(from).length - 1, 1, `coastal-shader.mjs: ${name}: ${from}`);
  assert.ok(tool.includes("const mesh = (id) => B.scene.getObjectByName('Coastal ground ' + id);"), 'capture-coastal-ground.mjs: the game\'s meshes by name');
  assert.ok(exporter.includes('c.rec.picture, [ti * TILE_M, tj * TILE_M, (ti + 1) * TILE_M, (tj + 1) * TILE_M], c.outline, c.raise);'), 'export-scene.mjs: each site over each tile, by its outline, raised over the sites under it');
});

test('the game still lays Golden Gate Park\'s ground as golden-gate-park/index.js has it, drawn with the shader capture-park-ground.mjs reads out', async () => {
  const park = read('waterfront/golden-gate-park/index.js'), shader = read('waterfront/ggp-ground/ground-material.js');
  const tool = read('visionos/tools/capture-park-ground.mjs'), exporter = read('visionos/tools/export-scene.mjs'), scenery = read('visionos/tools/capture-scenery.mjs');
  const { PARK_EDITS, PATCH_LINES, PARK_PATCHES, PARK_CUTOFF, NEAR_LAWN } = await import('../tools/capture-park-ground.mjs');
  const { PARK_GROUND } = await import('../tools/capture-scenery.mjs');
  // index.js: the seven patches, each a 10 m lattice lifted over the ground it is handed, in the game's park material
  for (const line of PATCH_LINES) assert.equal(park.split(line).length - 1, 1, `index.js: ${line}`);
  assert.equal(PARK_PATCHES.length, 7);
  {
    const { groundPieces } = await import('../../waterfront/ggp-ground/dressed.mjs');
    assert.deepEqual(groundPieces().map(({ id, bounds, detail }) => ({ id, bounds, detail: Boolean(detail) })), PARK_PATCHES.map(({ id, bounds, detail }) => ({ id, bounds, detail: Boolean(detail) })), 'dressed.mjs groundPieces: the patches the tool has');
  }
  assert.ok(park.includes('const [x0,z0,x1,z1]=bounds, nx=(x1-x0)/10, nz=(z1-z0)/10;'), 'index.js: the patches\' 10 m lattice');
  assert.ok(park.includes('for (let i=0;i<p.count;i++)p.setY(i,ground(p.getX(i),p.getZ(i))+lift);'), 'index.js: lifted over the ground');
  // ground-material.js: the cut-out on the aerial's outline, the lawn near the eye and the graded aerial far off
  assert.ok(shader.includes(`export function createParkGroundMaterial(renderer, { map = null, alphaTest = ${PARK_CUTOFF}, polygonOffsetFactor = -1, name = 'ggp-ground' } = {}) {`), 'ground-material.js: alphaTest = PARK_CUTOFF');
  assert.ok(shader.includes('const mat = new T.MeshStandardMaterial({ map, roughness: 1, alphaTest: map ? alphaTest : 0, polygonOffset: true, polygonOffsetFactor, polygonOffsetUnits: -1 });'), 'ground-material.js: a lit, rough, cut-out material');
  assert.ok(shader.includes(`export const NEAR_LAWN = Object.freeze([${NEAR_LAWN.join(', ')}]);`), 'ground-material.js: NEAR_LAWN');
  assert.ok(shader.includes('float dist = length(vViewPosition);'), 'ground-material.js: near by the distance from the eye (the capture: from the ride)');
  // the capture's edits read out of the game's own shader text, each once; it draws the game's own meshes by name
  for (const [name, [from]] of Object.entries(PARK_EDITS)) assert.equal(shader.split(from).length - 1, 1, `ground-material.js: ${name}: ${from}`);
  assert.ok(tool.includes("const mesh = (id) => B.scene.getObjectByName('vision park edges ' + id) ?? B.scene.getObjectByName('Golden Gate Park ' + id);"), 'capture-park-ground.mjs: the game\'s meshes by name');
  // the scenery capture leaves those meshes to it, and the exporter cuts each patch to the tiles
  for (const p of PARK_PATCHES) assert.ok(PARK_GROUND.test('Golden Gate Park ' + p.id), `capture-scenery.mjs PARK_GROUND: ${p.id}`);
  assert.ok(PARK_GROUND.test('Golden Gate Park road shoulders'), 'capture-scenery.mjs: the shoulders are park-edges.mjs\'s');
  assert.ok(!PARK_GROUND.test('Golden Gate Park trees'), 'capture-scenery.mjs: the trees stay in the scenery');
  assert.ok(scenery.includes("if (PARK_GROUND.test(o.path.split('/')[0]) || JEFFERSON_FAR.test(o.path)) continue;"), 'capture-scenery.mjs: the patches left out by their names');
  assert.ok(exporter.includes('parkPart(p.site, p.normals, p.rec, p.alpha, [ti * TILE_M, tj * TILE_M, (ti + 1) * TILE_M, (tj + 1) * TILE_M])'), 'export-scene.mjs: each patch over each tile');
});

test("the game still dresses Golden Gate Park's strips and lays its drives' shoulders as park-edges.mjs runs them, in the shaders capture-park-ground.mjs reads out", async () => {
  const kerbs = read('waterfront/ggp-ground/kerbs.js'), walk = read('waterfront/ggp-ground/walk-material.js'), roadside = read('waterfront/roadside.js');
  const park = read('waterfront/golden-gate-park/index.js'), main = read('waterfront/main.js'), shader = read('waterfront/ggp-ground/ground-material.js');
  const tool = read('visionos/tools/capture-park-ground.mjs'), exporter = read('visionos/tools/export-scene.mjs');
  const { WALK_EDITS, WALK_TOP_EDITS, PARK_EDITS, FACE_SWATCH, EDGE_FAMILIES } = await import('../tools/capture-park-ground.mjs');
  const { EDGE_NAMES, FACE_KIND, KERB_BAND_M } = await import('../tools/park-edges.mjs');
  // roadside.js hands every chunk of strips its curb stream puts up to the dressing, with the chunk's segments
  for (const line of [
    'dressParkWalks(mesh, segments); // Golden Gate Park: walks, kerbs and verges over the strips (ggp-ground/kerbs.js)',
    // (since Dec 2026 each chunk drawn with a ramp at each open end: withEndRamps, as export-scene.mjs's side kerbs)
    'return chunk.segments.length ? drawn(chunk.segments) : null;',
    'const drawn=(segments)=>{const all=withEndRamps(segments,seg=>ferry.has(seg));return add(curbGeometry(all),all);};',
  ]) assert.equal(roadside.split(line).length - 1, 1, `roadside.js: ${line}`);
  // index.js sets the park ground up with main.js's terrain ground (park-edges.mjs: meshGroundHeight over the world) and updates its shoulders by the eye
  assert.ok(park.includes('const parkGround=setParkGround(scene,ground,()=>parkWalkMaterials(renderer));'), 'index.js: setParkGround');
  assert.ok(park.includes('groves.update(eye);concourse.update(eye);parkGround.update(eye);'), 'index.js: the shoulders by the eye');
  assert.ok(main.includes('const terrainGround = (x, z) => meshGroundHeight(world, x, z);') && main.includes('createGoldenGatePark(scene,terrainGround,renderer,clearTreeSite)'), 'main.js: the park on the terrain ground');
  // kerbs.js: its meshes by the names park-edges.mjs takes, the face's kind and height, the shoulders' build by the eye
  for (const line of [
    'export function setParkGround(scene, ground, makeMaterials) {',
    "ctx.api = { update: updateShoulders, info: () => ({ dressedSegments: ctx.dressed, shoulderTiles: ctx.tiles.size }) };",
    "const park = segments.filter((g) => inGoldenGatePark(...mid(g)));",
    "const pan = segments.filter((g) => !inGoldenGatePark(...mid(g)) && inPanhandle(...mid(g)));",
    "add(build(W.pos, W.idx, { ggWalk: [W.attr, 4] }), walk, label + ' walks');",
    "add(build(V.pos, V.idx, {}), lawn, label + ' verges');",
    "add(build(G.pos, G.idx, { ggAcross: [G.across, 1] }), gutter, label + ' gutters');",
    "const m = new T.Mesh(g, lawn); m.name = 'Golden Gate Park road shoulders';",
    `[sa, 0, 2, 0], [sb, 0, 2, 0], [sa, 0, 2, ${FACE_SWATCH.top}], [sb, 0, 2, ${FACE_SWATCH.top}], [-a.nx, 0, -a.nz]);`,
  ]) assert.equal(kerbs.split(line).length - 1, 1, `kerbs.js: ${line}`);
  assert.deepEqual(Object.values(EDGE_NAMES).map((n) => n.replace('Golden Gate Park ', '')), ['walks', 'verges', 'gutters', 'road shoulders']);
  // walk-material.js: the verges and shoulders in the park ground material (no aerial), the walk its own; the capture's edits once each
  assert.ok(walk.includes("return { lawn: createParkGroundMaterial(renderer, { name: 'ggp-verge', polygonOffsetFactor: 0 }), walk: walkMaterial(renderer), gutter: gutterMaterial(),"), 'walk-material.js: parkWalkMaterials');
  assert.ok(walk.includes('const mat = new T.MeshStandardMaterial({ roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });'), 'walk-material.js: the walk\'s roughness 0.88');
  assert.ok(exporter.includes("const walkMat = dresses ? parkMaterial('walks', 0.88) : -1, vergeMat = dresses ? parkMaterial('verges', 1) : -1;"), 'export-scene.mjs: the walk\'s roughness 0.88, the verges\' 1 (none where the drive dresses no strip)');
  for (const [name, [from]] of Object.entries(WALK_TOP_EDITS)) assert.equal(walk.split(from).length - 1, 1, `walk-material.js: ${name}: ${from}`);
  assert.deepEqual(Object.keys(WALK_TOP_EDITS), [...Object.keys(WALK_EDITS), 'band']);
  // (the kerb band's width, the cut park-edges.mjs bandSplit makes, and the walk's t is the attribute's second)
  assert.ok(WALK_TOP_EDITS.band[0].startsWith(`float kerbBand = 1.0 - smoothstep(${KERB_BAND_M} - lineW, ${KERB_BAND_M} + lineW, t);`), 'park-edges.mjs KERB_BAND_M is the shader\'s band');
  assert.ok(walk.includes('float s = vGgWalk.x, t = vGgWalk.y, kind = vGgWalk.z, width = vGgWalk.w;'), 'walk-material.js: ggWalk is (s, t, kind, width)');
  assert.ok(WALK_EDITS.out[0].startsWith(`diffuseColor.rgb = kind > ${FACE_KIND} ?`), 'park-edges.mjs FACE_KIND is the shader\'s');
  assert.ok(shader.includes("${map ? 'vec3 aerial = diffuseColor.rgb;' : 'vec3 aerial = low;'}"), 'ground-material.js: no map, the overview');
  for (const [name, [from]] of Object.entries(PARK_EDITS)) assert.equal(shader.split(from).length - 1, 1, `ground-material.js: ${name}`);
  assert.deepEqual(EDGE_FAMILIES, { shoulders: 'lawn', verges: 'lawn', walks: 'walk' });
  assert.ok(tool.includes("const mod = await import('/waterfront/ggp-ground/walk-material.js');"), 'capture-park-ground.mjs: the game\'s own materials');
});

test('the game still draws its street trees at the far level out to 700 m, placed from cells out past that, as the scenery capture takes them', async () => {
  const foliage = read('src/render/foliage.ts'), detail = read('src/render/street-detail.ts'), tool = read('visionos/tools/capture-scenery.mjs');
  const { FAR_TREES_M, REACH_M } = await import('../tools/capture-scenery.mjs');
  // foliage.ts: every placed tree within FOLIAGE_FAR_M of the eye is drawn, the nearest at the near and
  // hero levels and the rest at the far level (level 1, the one the capture draws every tree with); since
  // Dec 24 a species with pictures (tree-cards.js, which the capture serves never used: FAR_MODELS) also
  // stands at the far level within FOLIAGE_FAR_M, under its fading nearer levels
  for (const line of [
    'export const FOLIAGE_FAR_M = 700;',
    'const reach = this.hasCards ? FOLIAGE_CARD_FAR_M : FOLIAGE_FAR_M;',
    'if (distance <= reach) candidates.push({ ...placement, distance, source: placement });',
    'let tierIndex = hero ? 2 : near ? 0 : 1;',
    'if (tierIndex === 1 && placement.distance > FOLIAGE_FAR_M) continue;',
    'if ((flat || placement.distance <= FOLIAGE_FAR_M) && this.farCount < FOLIAGE_FAR_LIMIT && place(placement, variant, flat ? at : 1)) this.farCount++;',
  ]) assert.ok(foliage.includes(line), `foliage.ts: ${line}`);
  assert.ok(tool.includes("['/waterfront/landscape/tree-cards.js', 'export const usesCard = (eyeY, treeY, height, flat) => eyeY - (treeY + height * 0.5) < STEEP * flat;', 'export const usesCard = () => false;'],"), 'capture-scenery.mjs: no tree as a picture');
  // street-detail.ts: the cells' trees are handed to the foliage layer out past that
  assert.ok(detail.includes('const TREES_NEAR_M = 1300;'), 'street-detail.ts: trees placed out to 1300 m');
  assert.ok(detail.includes('this.treeQueue = this.near(x, z, TREES_NEAR_M, (cell) => cell.trees.length > 0 && cell.treesPlaced === false);'), 'street-detail.ts: by that distance');
  assert.ok(FAR_TREES_M > REACH_M && FAR_TREES_M + 100 / 2 <= 700, 'the capture takes trees from a station no further than the game draws them');
  for (const line of [
    'const far = level || parkTree ? treeReach : reach;',
    'const lane = o.instanced && (o.path.startsWith(FOLIAGE) || o.path.startsWith(PARK_TREES)) ? treeCorridor : corridor;',
    "const FOLIAGE = 'waterfront-city/sf:foliage';",
  ]) assert.ok(tool.includes(line), `capture-scenery.mjs: ${line}`);
});

test('the game still picks its near and close-up street trees, and bends and tints them, as near-trees.mjs and the app\'s NearTreePicker do', () => {
  const foliage = read('src/render/foliage.ts'), crowns = read('waterfront/street-canopy/tree-crowns.js');
  const tool = read('visionos/tools/near-trees.mjs'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearTrees.swift');
  // foliage.ts FoliageLayer.update: picked again each REPICK_M, nearest first (then x, then z), near
  // within 110 m and close up within 40 m, each held 8 m once there, counted against the limits. That is
  // the game's rule for a species without pictures: at ?quality=low (city.js gives installStreetCrowns
  // cards: false) every street tree, which the headset takes. At other qualities a species with pictures
  // is soft (setCards soft: DetailRings): its levels share the pixels of a tree in dithered bands round two
  // radii that ease toward the 24th and 192nd nearest trees, which RealityKit's materials cannot draw
  // (README gap list)
  for (const line of [
    'const REPICK_M = 12;',
    'if (!this.dirty && Math.hypot(cameraX - this.lastX, cameraZ - this.lastZ, this.hasCards ? cameraY - this.lastY : 0) < REPICK_M) return;',
    'candidates.sort((a, b) => a.distance - b.distance || a.x - b.x || a.z - b.z);',
    'const near = placement.distance <= FOLIAGE_NEAR_M + (last !== undefined && last !== 1 ? FOLIAGE_LEVEL_HOLD_M : 0) && this.nearCount < FOLIAGE_NEAR_LIMIT;',
    'const hero = near && levels.length > 2 && placement.distance <= FOLIAGE_HERO_M + (last === 2 ? FOLIAGE_LEVEL_HOLD_M : 0) && this.heroCount < FOLIAGE_HERO_LIMIT;',
    'if (near) this.nearCount++; else this.farCount++;',
    'if (hero) this.heroCount++;',
    // (a level's capacity is the limit itself for the species with models: it never drops a near tree)
    'const capacity = level === 1 ? (species === 5 ? 12 : species === 2 ? 32 : species >= 3 ? 768 : FOLIAGE_FAR_LIMIT)',
    ': level === 2 ? (this.rings[species] ? SOFT_HERO_LIMIT : FOLIAGE_HERO_LIMIT) : species === 5 ? 12 : species === 2 ? 32 : FOLIAGE_NEAR_LIMIT;',
    // (each level's leaves bent and darkened as near-trees.mjs NEAR_TREE_LEVELS bends them)
    'const leaves = new THREE.InstancedMesh(bendLeafNormals(prototype.leaves, { amount: level === 1 ? 0.45 : 0.6, occlusion: level === 1 ? 0.2 : 0.35 }), look.leaves, capacity);',
    // (the soft rule only for a species given pictures)
    'const rings = this.rings[placement.species];',
    'if (options.soft) (this.rings[species] = new DetailRings()).restart(null);',
    // (bark and leaves one tint; a knocked tree drawn at its level in another pose)
    'tier.set.setColor(1, count, placement.tint); tier.set.setColor(0, count, placement.tint);',
    '/** Draw some trees in another pose (knocked over); repicks on the next update. */',
  ]) assert.ok(foliage.includes(line), `foliage.ts: ${line}`);
  // tree-crowns.js: the close-up level is the model itself (added when its file is in), the near one its
  // _lod1 (its bark the model's own only with pictures), the far one its _lod2; pictures (soft) unless cards: false
  for (const line of [
    "const [near, far, own] = await Promise.all([tree(name + '_lod1'), tree(name + '_lod2'), ownWood(name) ? tree(name) : null]);",
    'near: { bark: (own ?? near).bark, leaves: near.leaves }, far: { bark: far.bark, leaves: far.leaves },',
    'const ownWood = (name) => pictures && OWN_WOOD.has(name);',
    'const full = Promise.all(names.map(tree));',
    'await full.then((heroes) => foliage.addHeroes(Number(species), heroes.map(({ bark, leaves }) => ({ bark, leaves }))),',
    "const pictures = options.cards !== false && options.models !== false && typeof fetch === 'function';",
    '}), { soft: true });',
  ]) assert.ok(crowns.includes(line), `tree-crowns.js: ${line}`);
  assert.ok(read('waterfront/city.js').includes("void installStreetCrowns(foliage, CITY_ASSET_ROOT, { cards: new URLSearchParams(globalThis.location?.search ?? '').get('quality') !== 'low',"), 'city.js: no pictures at ?quality=low');
  for (const line of [
    "near: { level: 0, suffix: '_lod1', amount: 0.6, occlusion: 0.35 },",
    "hero: { level: 2, suffix: '', amount: 0.6, occlusion: 0.35 },",
    'const isNear = distance <= rule.nearM + (was !== undefined && was !== 1 ? rule.holdM : 0) && near < rule.nearLimit;',
    'const isHero = !!t.hero && distance <= rule.heroM + (was === 2 ? rule.holdM : 0) && hero < rule.heroLimit;',
  ]) assert.ok(tool.includes(line), `near-trees.mjs: ${line}`);
  // the app's picker: the same rule, in Swift
  for (const line of [
    'if !dirty, hypot(x - lastX, z - lastZ) < rule.repickM { return false }',
    'guard d <= rule.nearM + (was != nil ? rule.holdM : 0), near < rule.nearLimit else { continue }',
    'let up = hero[t] && d <= rule.heroM + (was == .hero ? rule.holdM : 0) && heroes < rule.heroLimit',
  ]) assert.ok(kit.includes(line), `NearTrees.swift: ${line}`);
});

test("Golden Gate Park's trees are still levelled by their distance from the eye, under the names the scenery capture takes them by, and its park life still moves", async () => {
  const groves = read('waterfront/golden-gate-park/groves.js'), life = read('waterfront/park-life/index.js'), tool = read('visionos/tools/capture-scenery.mjs');
  const near = read('visionos/tools/near-trees.mjs'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/GroveTrees.swift');
  const { FAR_TREES_M, NEAR_TREE_BAND_M } = await import('../tools/capture-scenery.mjs');
  // groves.js: the hero model within HERO_M of the eye, the light model within NEAR_M, each with its
  // turned fill within FILL_M, the lightest within MID_M, lobes past that, the distance in three
  // dimensions to 0.4 of the tree's height; bucketed again each 8 m or second; one instanced mesh a
  // level of each species and variant, the bark and the leaves under one name
  // (and a picture of the full model past CARD_M, which the capture is served off: no tree the app draws near is a picture)
  for (const line of [
    'export const HERO_M = 34, NEAR_M = 150, FILL_M = 90, CARD_M = 230, LOW_CARD_M = 120, MID_M = 560, FAR_M = 1250, EDGE_M = 2600;',
    'const ground = (t) => (t.y === undefined || t.slot % 8 === sorts % 8 ? (t.y = groundFn(t.x, t.z)) : t.y);',
    'const y = ground(t), d = Math.hypot(t.x - eye.x, y + t.height * 0.4 - eye.y, t.z - eye.z);',
    'const level = d < HERO_M ? 0 : d < NEAR_M ? 1 : d < MID_M ? 2 : d < FAR_M ? 3 : 4;',
    "if (m.fill && d < (t.species === 'cypress' || t.species === 'pine' ? NEAR_M : FILL_M)) {",
    'const card = d > cardM && variant?.card?.ready() && usesCard(eye.y, y, t.height, Math.hypot(t.x - eye.x, t.z - eye.z));',
    'if (!lastEye || Math.hypot(eye.x - lastEye.x, eye.y - lastEye.y, eye.z - lastEye.z) > 8 || now - lastAt > 1000 || (models && !info.bucketedModels)) {',
    'for (const m of [bark, leaves]) { m.count = 0; m.name = `${name} tree ${sp}.${v} level ${level}`;',
    "fill.count = 0; fill.name = bark.name + ' fill';",
    "const root = new T.Group(); root.name = name + ' trees';",
    "{ name: 'Golden Gate Park', center: [-7770, 2900], half: [2600, 650], low });",
  ]) assert.ok(groves.includes(line), `groves.js: ${line}`);
  assert.ok(read('waterfront/landscape/tree-cards.js').includes('export const usesCard = (eyeY, treeY, height, flat) => eyeY - (treeY + height * 0.5) < STEEP * flat;'));
  // (the capture takes every grove tree at its lightest level, the page served HERO_M and NEAR_M 0, and
  // holds those within the band tree by tree for the app to draw at the groves' levels: a tree 150 m
  // from an eye on a road stands within the band; the lightest level is drawn out past the trees' reach
  // in the game too)
  assert.ok(NEAR_TREE_BAND_M >= 150 + 30 && FAR_TREES_M + 100 / 2 < 560);
  for (const line of [
    "['/waterfront/golden-gate-park/groves.js', 'export const HERO_M = 34, NEAR_M = 150,', 'export const HERO_M = 0, NEAR_M = 0,'],",
    "['/waterfront/landscape/tree-cards.js', 'export const usesCard = (eyeY, treeY, height, flat) => eyeY - (treeY + height * 0.5) < STEEP * flat;', 'export const usesCard = () => false;'],",
    "const PARK_TREE = /^Golden Gate Park tree \\S+ level ([0-2])( fill)?$/;",
    "if (parkTree && (parkTree[1] !== '2' || parkTree[2])) continue;",
    "const GROVE_TREE = /^Golden Gate Park tree (\\S+) level 2$/;",
    "const EXCLUDE_TOP = /^(park life|",
  ]) assert.ok(tool.includes(line), `capture-scenery.mjs: ${line}`);
  // the groves' pick in near-trees.mjs and the app's GrovePicker: the same distance, the same bands, strictly within
  for (const line of [
    'const d = Math.hypot(t.x - x, t.centre - y, t.z - z);',
    'if (!(d < rule.nearM)) continue;',
    'picks.set(t.id, { level: d < rule.heroM ? 0 : 1, fill: !!t.fill && d < ((rule.fillNear ?? []).includes(t.species) ? rule.nearM : rule.fillM) });',
  ]) assert.ok(near.includes(line), `near-trees.mjs: ${line}`);
  for (const line of [
    'if !dirty, let last, simd_distance(eye, last) <= rule.moveM, seconds - lastAt <= rule.seconds { return nil }',
    'guard d < rule.nearM else { continue }',
    'if !t.fill { reach.append(-1) } else if near.contains(t.species) { reach.append(rule.nearM) } else { reach.append(rule.fillM) }',
    'next[t] = Pick(hero: d < rule.heroM, fill: d < fillReach[t])',
  ]) assert.ok(kit.includes(line), `GroveTrees.swift: ${line}`);
  // park-life: its people, dogs and games are posed on every frame by their activities
  assert.ok(life.includes("const root = new T.Group(); root.name = 'park life'; scene.add(root);"), 'park-life/index.js: its group');
});

test('the opening run\'s finish is still left, noted and, with the loop fare, booked and pointed to as the game does it', async () => {
  const main = read('waterfront/main.js'), sticky = read('waterfront/sticky/index.js'), instruments = read('waterfront/instruments.js');
  const core = read('visionos/core/drive-core.mjs'), session = read('visionos/core/race-session.mjs'), fares = read('visionos/core/fare-session.mjs');
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift');
  const { PARK_NOTE } = await import('../core/drive-core.mjs');
  const { FARE_WORDS } = await import('../core/fare-session.mjs');
  const { OPENING_COURSE } = await import('../../waterfront/sticky/opening-course.mjs');
  const { openingDef } = await import('../../waterfront/race/opening-race.mjs');
  const { AGAIN_NOTE_S } = await import('../../waterfront/sticky/presidio-run.mjs');
  const { SHOW_S } = await import('../../waterfront/finish/look.mjs');
  const { PRESIDIO_DROP } = await import('../../waterfront/marina-fare.mjs');
  // main.js: the ride reserved from the line at the race's start, booked by hand with the note,
  // its stops held clear of cars on the kerbs the game streams (the core's dispatchCurbs and canPlanLoad)
  for (const line of [
    'const dispatchCurbs={contact:(x,z)=>curbs.contact(x,z) || curbs.stream.plannedContact(x,z)};',
    'const canPlanLoad = target => clearFareStop(world, dispatchCurbs, parked, target);',
    'const origin = route.at(finish, route.lane(finish));',
    'parkTrip = makeMarinaFare({ dispatch, car: origin, viewer: car, sequence: meter.read().rides + 1, canLoad: canPlanLoad });',
    // (since Jan 1 the calm ride, issue 911: the ride from Crissy Field's Mason St pickup, not the one reserved at the line)
    "function startParkRide({ at = 'marina' } = {}) {",
    "const trip = at === 'marina' ? parkTrip : null;",
    'return bookTrip(trip ?? makeMarinaFare({ dispatch, car, sequence: meter.read().rides + 1, canLoad: canPlanLoad, at }), true);',
  ]) assert.ok(main.includes(line), `main.js: ${line}`);
  for (const line of [
    'const line = race.course.route, origin = line.at(slice.race.finish, line.lane(slice.race.finish));',
    'parkTrip = makeMarinaFare({ dispatch: parkDispatch(), car: origin, viewer: car, sequence: race.wallet().rides + 1, canLoad: canPlanLoad });',
    "function startParkRide({ at = 'marina' } = {}) {",
    "const reserved = at === 'marina' ? parkTrip : null;",
    'const trip = reserved ?? makeMarinaFare({ dispatch: parkDispatch(), car, sequence: wallet.rides + 1, canLoad: canPlanLoad, at });',
    'parkBooked = shift.book(trip, true);',
    'if (!picked && loopFare) reserveParkRide();',
    "if (end === 'line') { finishAt = tick + Math.round(SHOW_S / DT); return; }",
    // (the headset's player is never a trainer rider: the calm ride is the list's row, or with the loop fare the Marina rider)
    'const plan = afterOpening({ ferry: true, loopFare, rider: false });',
    'const booked = Boolean(plan.book) && startParkRide({ at: plan.book });',
    "const calm = booked && plan.book === 'crissy';",
    "instruction: calm ? '' : booked ? PARK_NOTE.booked : '', seconds: PARK_NOTE.seconds, name: PARK_NOTE.course });",
    'getaway?.afterLine({ place: r.place, of: r.of, seconds: r.seconds, cents: (r.reward ?? 0) + (r.purse ?? 0) }, { booked, crissyRow: plan.row });',
  ]) assert.ok(core.includes(line), `drive-core.mjs: ${line}`);
  // (the player went on: second-game.mjs wentOn, and the core's: a race on, or a fare session's target, a fare's pickup or drop)
  assert.ok(read('waterfront/sticky/second-game.mjs').includes("export const wentOn = (fare, racePhase) => (Boolean(fare) && fare.phase !== 'complete') || ['grid', 'countdown', 'racing'].includes(racePhase);"));
  assert.ok(core.includes('if (race || shift?.target()) { getaway?.raceLeft(); return; }'));
  // sticky/index.js: the ride only with ?loopFare=1, reserved at the opening run's start; the finish at
  // the line (the race left at once, the place first for SHOW_S, then the ride if asked and the note, no
  // kicker), else the race left and offerAgain's note; the note's seconds; gone once the rider rides
  for (const line of [
    "const loopFare = params.get('loopFare') === '1'; // (the loop's old second half, a fare to Fort Point)",
    'if (ok) { opening.raced = true; raceBtn.hidden = true; if (ferry && loopFare) act.reserveParkRide(opening.course); }',
    "if (onOpening && raceInfo.openingRun && result && (info.phase === 'result' || info.phase === 'banner') && opening.finishShown !== info.raceId) {",
    "if (raceInfo.how === 'line' && (result.reward > 0 || result.how === 'line' || result.seconds > 0) && raceInfo.field.crossed.player > 0) showFinish(raceInfo);",
    "else { run = runOff(run); if (raceInfo.how !== 'forfeit') leaveRace(); offerAgain('Race unfinished', 'No finish reward', false); }",
    'leaveRace();',
    'await new Promise((done) => setTimeout(done, SHOW_S * 1000)); // (the place has the screen first: finish/)',
    // (since Dec 30 sticky/second-game.mjs wentOn: a complete fare no longer counts as going on, as the core's shift?.target())
    'if (wentOn(get().fare, race.info().phase)) { run = runOff(run); send().catch(() => {}); return; } // (the player went on already: no note, and the time still counts)',
    "const placeText = ordinal(place) + ' of ' + of;",
    'const plan = afterOpening({ ferry, loopFare, rider: Boolean(globalThis.__fogRaceEnd?.riding?.()) });',
    'const booked = Boolean(plan.book) && act.startParkRide({ at: plan.book });',
    "const calm = booked && plan.book === 'crissy';",
    'crissyRow = plan.row;',
    // (since Dec 30 the race-end chooser, race-end/view.js: the headset has none and no getaway, so the game's own
    // path without one, `runOff` unless the loop's fare is booked, as the core's)
    'const chooser = !booked && globalThis.__fogRaceEnd;',
    "const wantSecond = !booked && run.phase === 'race' && secondWanted(globalThis.__fogMissions);",
    'const second = !chooser && wantSecond && startSecond();',
    'if (chooser) offerAfterOpening(chooser, { raced, wantSecond });',
    "else run = booked || second ? raceDone(run, raced, runT, second ? 'mission' : 'fare') : runOff(run);",
    "const line = r.reward ? placeText + ' · ' + runClock(seconds)",
    ": runClock(seconds) + (r.purse ? ' · purse +$' + Math.round(r.purse / 100) : '');",
    "const note = showFinishNote(r.reward ? 'You earned $1,000' : placeText, line,",
    "calm ? '' : booked ? 'Brake · Marina Blvd pickup' : second ? 'Next: a getaway' : '', '');",
    'export const FINISH_NOTE_MS = 7000;',
    'function showFinishNote(title, line, instruction, kicker = openingRace.name, ms = FINISH_NOTE_MS) {',
    'showFinishNote(title, line, againText(hintDevice()), undefined, AGAIN_NOTE_S * 1000);',
    "if (finishNote && g.fare?.parkRide && g.fare.phase === 'drop') { finishNote.remove(); finishNote = null; }",
    // (the arrow: hidden under the note, its picture hidden within 8 m, its words)
    "arrow.hidden = document.body.classList.contains('pg-goal') || !(target && g.mode === 'driver' && (g.fare?.phase === 'drop' || g.fare?.parkRide)) || Boolean(card || mission || finishNote?.isConnected);",
    "arrowSvg.style.visibility = d < 8 ? 'hidden' : '';",
    "? (g.fare.phase === 'drop' ? (g.fare.drop?.label ?? 'Fort Point') : g.fare.calm ? 'Passenger at ' + g.fare.pickup.label : 'Marina Blvd pickup')",
    "const words = label + ' · ' + distanceText(d);",
  ]) assert.ok(sticky.includes(line), `sticky/index.js: ${line}`);
  assert.equal(PARK_NOTE.title, 'You earned $1,000');
  assert.equal(PARK_NOTE.booked, 'Brake · Marina Blvd pickup');
  assert.equal(PARK_NOTE.seconds * 1000, 7000);
  assert.equal(PARK_NOTE.course, '');
  assert.deepEqual([PARK_NOTE.unfinished, PARK_NOTE.noReward, PARK_NOTE.againSeconds, PARK_NOTE.purse(2550)], ['Race unfinished', 'No finish reward', AGAIN_NOTE_S, ' · purse +$26']);
  // (the Ferry Building's opening race is the opening course: its name over the unfinished note)
  assert.equal(PARK_NOTE.againCourse, openingDef().name);
  assert.equal(OPENING_COURSE.name, openingDef().name);
  assert.equal(SHOW_S, 3.2);
  // (the core's ends are the sticky's tests, at the race's banner or result)
  assert.ok(session.includes("openingEnd: () => (state.openingRun && (state.phase === 'banner' || state.phase === 'result') && finishSeen"), 'race-session.mjs openingEnd');
  assert.ok(session.includes("? (state.how === 'line' && crossedAt.has('player') ? 'line' : state.how ?? 'left') : null),"), 'race-session.mjs openingEnd: how');
  // the arrow's words and their distance, as the core words them
  assert.equal(FARE_WORDS.parkArrowPickup, 'Marina Blvd pickup');
  assert.equal(FARE_WORDS.parkArrowDrop, 'Fort Point');
  assert.equal(PRESIDIO_DROP.label, 'Fort Point · Golden Gate Bridge');
  assert.ok(fares.includes("const label = fare.parkRide ? (fare.phase === 'drop' ? (fare.drop?.label ?? FARE_WORDS.parkArrowDrop) : fare.calm ? FARE_WORDS.calmArrow(fare.pickup.label) : FARE_WORDS.parkArrowPickup) : (fare.phase === 'drop' ? FARE_WORDS.dropArrow : FARE_WORDS.pickupArrow);"), 'fare-session.mjs goalArrow label');
  assert.equal(FARE_WORDS.calmArrow('Crissy Field'), 'Passenger at Crissy Field');
  assert.ok(fares.includes("return { words: label + ' · ' + distanceText(d), bearing, metres: d, hidden: d < 8 };"), 'fare-session.mjs goalArrow');
  // instruments.js: the dashboard's words on the ride
  assert.ok(instruments.includes(`const marinaPickup = '${FARE_WORDS.marinaPickup}';`) && instruments.includes(`const parkDrop = '${FARE_WORDS.parkDrop}';`), 'instruments.js marinaPickup and parkDrop');
  // the app: the note goes once the ride's rider rides, and no arrow shows under it
  for (const line of [
    'if finishNote != nil, core.shift != nil, frame.farePhase == .drop { finishNote = nil }',
    'hud.fare?.goal = nil',
    // (nor the calm ride's card, calmCardFrame's `!finishNote?.isConnected`; the list's calm row takes the note away and its ride is adopted)
    'hud.fare?.card = nil',
    'case "park-off":',
    'if core.shift == nil, fresh.contains(where: { ($0.type == "park" && $0.booked == true) || $0.type == "park-off" }) { adoptPark(frame) }',
  ]) assert.ok(loop.includes(line), `DriveLoop.swift: ${line}`);
});

test('the app icon is the approved Fog City icon as visionOS\'s three layers, committed and compiled by the build', () => {
  // Assets.xcassets/AppIcon.solidimagestack: the icon the owner approved on Dec 30 2026 for every app, as visionOS
  // draws one: up to three 1024 px layers a little apart in depth, front first, the back one opaque
  const STACK = 'visionos/FogCityVision/Assets.xcassets/AppIcon.solidimagestack';
  const stack = JSON.parse(read(`${STACK}/Contents.json`));
  assert.deepEqual(stack.layers.map((l) => l.filename), ['Front.solidimagestacklayer', 'Middle.solidimagestacklayer', 'Back.solidimagestacklayer']);
  for (const [layer, file, alpha] of [['Front', 'front.png', true], ['Middle', 'middle.png', true], ['Back', 'back.png', false]]) {
    const set = JSON.parse(read(`${STACK}/${layer}.solidimagestacklayer/Content.imageset/Contents.json`));
    assert.deepEqual(set.images, [{ filename: file, idiom: 'vision', scale: '2x' }], `${layer}: one picture for the headset`);
    const png = readFileSync(new URL(`../../${STACK}/${layer}.solidimagestacklayer/Content.imageset/${file}`, import.meta.url));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', `${layer}: a PNG`);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1024, 1024], `${layer}: 1024 px square`);
    // (the colour type: 6 with alpha, 2 without: the back layer must be opaque)
    assert.equal(png[25], alpha ? 6 : 2, `${layer}: ${alpha ? 'see-through where the layers behind show' : 'opaque'}`);
  }
  // the app compiles it as its icon, and nothing at build time draws over it any more
  const project = read('visionos/FogCityVision/project.yml');
  assert.ok(project.includes('ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon') && project.includes('- path: Assets.xcassets'), 'project.yml: the catalog and its icon');
  assert.ok(!project.includes('draw-vision-icon'), 'project.yml: no pre-build step redraws the icon');
  assert.ok(!read('.gitignore').includes('AppIcon.solidimagestack'), '.gitignore: the layers are committed');
});

test("the soft flare round a moving car's lit lamps is still glow.js's, placed by fleet.js as lamp-glow.mjs reads it", async () => {
  const { LAMP_GLOW: L } = await import('../tools/lamp-glow.mjs');
  const glow = read('waterfront/taxi-lighting/glow.js'), fleet = read('waterfront/taxi-lighting/fleet.js'), view = read('waterfront/traffic-view.js');
  const g = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
  // (glowAlpha and glowProfile run these lines; the app's LampGlow does too)
  for (const line of [
    'float d = max(0.2, -mv.z);',
    `float facing = smoothstep(${g(L.facing[0])}, ${g(L.facing[1])}, dot(n, normalize(-mv.xyz)));`,
    'float fog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);',
    `float a = lampLevel * facing * uGain * (1.0 - ${g(L.fogShare)} * fog);`,
    'vColor = lampColor * a;',
    `float px = clamp(lampSize * uSpread * uScale / d, ${g(L.px[0])}, uMaxSize);`,
    `gl_PointSize = a > ${g(L.minAlpha)} ? px : 0.0;`,
    'mv.xyz += normalize(-mv.xyz) * min(uPull, d * 0.5);',
    'if (r2 >= 1.0) discard;',
    `float g = (exp(-r2 * ${g(L.profile[0][1])}) * ${g(L.profile[0][0])} + exp(-r2 * ${g(L.profile[1][1])}) * ${g(L.profile[1][0])}) * (1.0 - r2);`,
    'gl_FragColor = vec4(vColor * g, 1.0);',
    `export function createGlow(capacity, { pull = ${L.pullM}, maxSize = ${L.px[1]} } = {}) {`,
    'uniforms.uGain.value = glow;',
    'uniforms.uSpread.value = spread;',
    "uniforms.uFogDensity.value = fog?.isFogExp2 ? fog.density : fog?.isFog ? 1.6 / Math.max(1, fog.far) : 0;",
  ]) assert.ok(glow.includes(line), `glow.js: ${line}`);
  // (gl_PointSize is the point's width in pixels and uScale the pixels a metre spans at a metre: the flare is size * spread metres across)
  // (since Dec 30 the angle's size, for the car's mirror whose cube cameras have a negative angle: the eye's is positive, the same sum)
  assert.ok(glow.includes('? (buffer.y * (camera.zoom || 1)) / (2 * Math.tan(T.MathUtils.degToRad(Math.abs(camera.fov)) / 2))'), 'glow.js: uScale');
  assert.ok(glow.includes('vec2 p = gl_PointCoord * 2.0 - 1.0;'), 'glow.js: the profile over the point');
  for (const line of [
    `...lamps.tail.map((a) => ({ ...a, role: 'tail', size: ${L.size.tail} })),`,
    `...lamps.head.map((a) => ({ ...a, role: 'head', size: ${L.size.head} })),`,
    `const stop = ${L.stopShare} * car.level.tail * (1 - car.level.brake) + car.level.brake;`,
    `const lvl = a.role === 'tail' ? stop : ${L.headShare} * headLevel;`,
    `if (lvl < ${L.minLevel}) continue;`,
    `p.copy(a.centre).addScaledVector(a.normal, ${L.liftM}).applyMatrix4(m);`,
    "glow.push(p, n, a.role === 'tail' ? GLOW_COLORS.red : GLOW_COLORS.white, a.size, lvl);",
    'headLevel = filament(headLevel, lampWeather.head, 1 / 30);',
    'glow.setWeather(lampWeather);',
    'if (!car.root.visible) continue;',
    'level: { tail: lampWeather.tail, brake: 0 },',
    'car.level.tail = filament(car.level.tail, target.tail, step);',
    'const e = stopTail(car.level.tail, car.level.brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);',
    "const lamps = { tail: anchors(root, roles, 'tail'), head: anchors(root, roles, 'head') };",
    'root.userData.fcLamps = { tail: plain(lamps.tail), head: plain(lamps.head) };',
  ]) assert.ok(fleet.includes(line), `fleet.js: ${line}`);
  // (the tiers' group takes the middle model's anchors, which refineFamily found on the family's middle model)
  for (const line of [
    'root.userData.fcLamps = tiers[slot[1]].userData.fcLamps;',
    'lamps: fleet.adopt(root, tail),',
    'if (!set.mid.userData.fcLamps) refineFamily(set.mid, v.model, env());',
  ]) assert.ok(view.includes(line), `traffic-view.js: ${line}`);
  // (the app: each flare a billboard of the round picture, its light read back from the lens's glow)
  const swift = read('visionos/FogCityVision/Sources/LampFlares.swift'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Traffic.swift');
  assert.ok(swift.includes('holder.components.set(BillboardComponent())'), 'LampFlareSet: each flare turned to the eye');
  assert.ok(swift.includes('quad.position = SIMD3(0, 0, Float(looks.glow.pullM))'), 'LampFlareSet: drawn pullM nearer the eye');
  // (the race's cabs: capture-game-cabs.mjs reads their flares from the game's own glow points, each
  // one's level dark, braking and backing; the app sums them by the lamps' levels, as apply() does)
  const cab = read('waterfront/taxi-lighting/index.js');
  for (const line of [
    'const glow = createGlow(Math.max(1, glows.length));',
    'const at = g.bulb.centre.clone().addScaledVector(g.bulb.normal, 0.02).applyMatrix4(modelToBody);',
    "g.slot = glow.push(at, n, g.color ?? (g.lamp === 'reverse' ? GLOW_COLORS.white : GLOW_COLORS.red), g.size, 0);",
    'body.add(glow.points);',
    '      let strength = level.brake;',
    "      if (g.lamp === 'head') strength = lampWeather.head * .53;",
    "      if (g.lamp === 'reverse') strength = level.reverse;",
    "      if (g.lamp === 'tail') strength = stopTail(level.tail, level.brake, .2, 1);",
    "      if (g.lamp === 'guide') strength = stopTail(level.tail, level.brake, .10, .19);",
    "      if (g.lamp === 'stop' || g.lamp === 'centre') strength *= .65;",
    '      glow.setLevel(g.slot, strength);',
    "level[k] = hasLedBanks && k === 'brake' && dt > 0 ? target[k] : filament(level[k], target[k], dt);",
    'glows: glows.map((g) => g.lamp),',
  ]) assert.ok(cab.includes(line), `taxi-lighting/index.js: ${line}`);
  assert.ok(kit.includes('Swift.max(0, dark + (brake - dark) * b + (reverse - dark) * r)'), 'LampGlow.CabFlare.level: the sum apply() makes');
  assert.ok(read('visionos/FogCityVision/Sources/DriveSession.swift').includes('let brake = car.led ? lamps.stopNow : lamps.stop'), "the rivals' flares by the brake an LED bank or a filament shows");
  assert.ok(kit.includes('return stopShare * t * (1 - brake) + brake'), "LampGlow.stopLevel: fleet.js's stop level");
  assert.ok(kit.includes('let a = level * t * t * (3 - 2 * t) * weather.glow * (1 - fogShare * fog)'), "LampGlow.alpha: glow.js's light");
});

test('the fleet\'s vertex colours are still multiplied into its cars as export-scene.mjs carries them (VERTEX_COLOURS)', () => {
  // (three's loader turns vertex colours on for a primitive that has them; the game's finishes clone
  // the material, so they stay on; the kerb cars drawn whole multiply them into their merged colours)
  const loader = readFileSync(new URL(import.meta.resolve('three/examples/jsm/loaders/GLTFLoader.js')), 'utf8');
  assert.ok(loader.includes('const useVertexColors = geometry.attributes.color !== undefined;') && loader.includes('if ( useVertexColors ) cachedMaterial.vertexColors = true;'), 'GLTFLoader: vertexColors where COLOR_0 is');
  assert.ok(read('waterfront/taxi-lighting/fleet-materials.js').includes('  const paint = source.clone();'), 'fleetPaint: a clone of the model\'s paint');
  const parked = read('waterfront/parked-detail.mjs');
  assert.ok(parked.includes("if (source.name === 'paint') {\n    const paint = fleetPaint(source);\n    paint.color.setScalar(1);"), 'parkedFinish: the paint white under the car\'s colour');
  const real = read('waterfront/street-life/real-cars.js');
  for (const line of [
    'if (tint) out.col.push(colour.r * tint.getX(k), colour.g * tint.getY(k), colour.b * tint.getZ(k));',
    "if (name === 'paint') { paintSrc ??= mat; bake(o, toCar, white, sets.paint); return; }",
    'paint.vertexColors = true;',
  ]) assert.ok(real.includes(line), `real-cars.js: ${line}`);
  // (the app: the traffic's car colour over a darker level's own; the parked and kerb cars' over the part's colour in the file)
  // (a getaway hunter, lent from the traffic: chase/index.js's paint over the same shade)
  const traffic = read('visionos/FogCityVision/Sources/TrafficCars.swift');
  for (const line of [
    'let shade: [Float] = spot.shade?.map { Float($0) } ?? [1, 1, 1]',
    'let c = linear.map { ParkedPaint.tint(linear: $0, over: shade) } ?? ParkedPaint.tint(colour, over: shade)',
  ]) assert.ok(traffic.includes(line), `TrafficCars.paint: ${line}`);
  assert.ok(read('visionos/FogCityVision/Sources/ParkedCars.swift').includes('paint.append((part: part, base: known ? Array(file.header.materials[material].base.prefix(3)) : [1, 1, 1]))'), 'WholeCarModel: each paint part\'s own colour');
});

test('the cab is still finished as vehicle.js createCab finishes it (export-scene.mjs CAB_FINISH)', async () => {
  const { CAB_FINISH } = await import('../tools/export-scene.mjs');
  const vehicle = read('waterfront/vehicle.js'), p = CAB_FINISH.paint;
  for (const line of [
    "if (material.name === 'rear_lens_cover') material.depthWrite = false;",
    "    if (material.name === 'paint') {\n      paints.push(material);\n" +
      `      material.metalness = ${p.metallic};\n      material.roughness = ${p.roughness};\n      material.clearcoat = ${p.clearcoat};\n      material.clearcoatRoughness = ${p.clearcoatRoughness};\n      if (ride?.paint) Object.assign(material, ride.paint.finish);\n`,
    // (since Dec 24 its shader also slides a street through the clear coat and shows dents and scuffs, since Dec 30 the real
    // street round the car too, a cube picture street-capture.js keeps: README gap list)
    '      dentPaint(material, dented);\n      streetShine(material, scuffed, ride?.paint?.street, true);\n    }',
    "if (material.name === 'glass') finishGlass(material, convertible);",
    "headlights.push({ material, optics: fitHeadlight(material, headBulbs, led) });",
    "const led = Boolean(lampPoints.headBulbs);",
  ]) assert.ok(vehicle.includes(line), `vehicle.js: ${line}`);
  assert.deepEqual(CAB_FINISH.noDepth, ['rear_lens_cover']);
  // (the open cab: main.js drives it unless ?cab=sedan)
  assert.ok(read('waterfront/main.js').includes("const openTop = params.get('cab') !== 'sedan';") && CAB_FINISH.convertible === true);
  assert.ok(read('waterfront/cab-glass.js').includes('  material.depthWrite = false;'), 'finishGlass: no depth written');
  assert.ok(read('waterfront/parked-detail.mjs').includes('pane.depthWrite = false;'), 'parkedFinish: the glass without depth');
  // (the app: a material the scene marks so writes no depth)
  assert.ok(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/FCMeshRealityKit.swift').includes('if m.depthWrite == false { pbr.writesDepth = false }'));
});

test('what the game draws see-through without depth writes is still drawn so (export-scene.mjs and the app carry it)', () => {
  const missed = [];
  const has = (file, line) => { if (!read(file).includes(line)) missed.push(`${file}: ${line}`); };
  // (three's GLTFLoader: every blended material of a car file, the cab's and the race cabs' glass too)
  const loader = readFileSync(new URL(import.meta.resolve('three/examples/jsm/loaders/GLTFLoader.js')), 'utf8');
  const blend = loader.indexOf('if ( alphaMode === ALPHA_MODES.BLEND ) {');
  assert.ok(blend > 0 && loader.slice(blend, blend + 200).includes('materialParams.depthWrite = false;'), 'GLTFLoader: a blended material writes no depth');
  has('visionos/tools/export-scene.mjs', "...(m.getAlphaMode() === 'BLEND' ? { depthWrite: false } : {}),");
  // (the game's own see-through things the scene draws, each without depth)
  has('waterfront/streetcar/index.js', '  // Drawn after the opaque body and cabin, without depth writes, so the near and far panes');
  has('waterfront/ghost/view.js', 'transparent: true, opacity: GHOST_VIEW.opacity, depthWrite: false });');
  has('waterfront/ghost/view.js', 'const tag = new T.Sprite(new T.SpriteMaterial({ map: texture, depthWrite: false, transparent: true }));');
  // (the stop's pool and curtain of light since Dec 24: drawn as the scene's stop marker draws them)
  has('waterfront/markers.js', 'transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,');
  has('waterfront/markers.js', 'transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: false,');
  has('waterfront/playground/view.js', 'transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide');
  // (since Dec 30 a stand-in picture until the badge is first shown, then badgeTexture's: capture-playground-badges.mjs draws that one)
  has('waterfront/playground/view.js', 'const badge = new T.Sprite(new T.SpriteMaterial({ map: NO_BADGE, transparent: true, depthWrite: false, fog: false }));');
  has('waterfront/playground/view.js', "markers.set(ch.id, { g, beam, ring, badge, y, picture: () => badgeTexture(ch.kind, ch.name) });");
  has('waterfront/race/waypoints-view.js', 'const unlit = (map, opacity = 1) => new T.MeshBasicMaterial({ map, transparent: true, opacity, side: T.DoubleSide, forceSinglePass: true, toneMapped: false, fog: false, depthWrite: false });');
  has('waterfront/race/field-game.js', 'const s = new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));');
  has('waterfront/race/pickups-view.js', 'depthWrite: false, toneMapped: false, fog: false, side: T.DoubleSide, forceSinglePass: true });');
  has('waterfront/race/fx.js', 'transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false,');
  has('waterfront/race/tyre-smoke-view.js', "vertexColors: true, transparent: true, depthWrite: false, roughness: 1,");
  has('waterfront/water-crash-view.js', 'const mat=new T.MeshBasicMaterial({color,transparent:true,depthWrite:false});');
  has('waterfront/air-taxis/model.js', 'return [g,new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:T.DoubleSide})];');
  has('waterfront/taxi-lighting/glow.js', '    transparent: true,\n    depthWrite: false,\n    blending: T.AdditiveBlending,');
  // (the app: the file's flag on lit and unlit parts, and the looks it makes itself)
  const kit = 'visionos/FogCityDriveKit/Sources/FogCityDriveKit/FCMeshRealityKit.swift', app = 'visionos/FogCityVision/Sources/';
  has(kit, 'if m.depthWrite == false { plain.writesDepth = false }');
  has(app + 'RaceFxView.swift', 'material.writesDepth = false // (as the game\'s: one puff never hides the puffs behind it)');
  has(app + 'RaceFxView.swift', 'm.writesDepth = false // (fx.js\'s sparks write no depth)');
  has(app + 'RaceFxView.swift', 'material.writesDepth = false // (fx.js\'s flames write no depth: the inner cone shows through the outer)');
  has(app + 'RaceBottles.swift', 'lit.writesDepth = false // (pickups-view.js glowMaterial: no depth written)');
  has(app + 'LampFlares.swift', 'look.writesDepth = false');
  has(app + 'WaterSplashView.swift', 'material.writesDepth = false');
  has(app + 'GhostCar.swift', "material.writesDepth = false // (view.js's sprite writes no depth)");
  assert.deepEqual(missed, []);
});

test("the street scenery capture still leaves out the junction boxes and their paint, which the exporter lays from street-detail.ts's own meshes", () => {
  const detail = read('src/render/street-detail.ts');
  // (since Dec 30 a cell keeps its junctions as they came and decodes them when built: the same marks)
  for (const line of ['this.group.name = "street-detail";', 'const floor: THREE.Mesh[] = [], junctions = cell.junctions.map(r => decodeJunction(r));', 'const m = buildMarkingMeshes(junctions, this.opts.ground);',
    'patch.name = `junctions ${cell.key}`;', 'paint.name = `road paint ${cell.key}`;']) assert.ok(detail.includes(line), `street-detail.ts: ${line}`);
  assert.ok(read('visionos/tools/capture-scenery.mjs').includes("if (sub === 'street-detail' && /^(road paint|junctions) /.test(names[2] ?? o.name)) return false;"), 'capture-scenery.mjs leaves both out');
  assert.ok(read('visionos/tools/export-scene.mjs').includes('const marks = buildMarkingMeshes(junctions, (x, z) => meshGroundHeight(world, x, z) ?? 0);'), 'export-scene.mjs lays them');
});

test('the park\'s groups are still stepped, placed and drawn as park-life/index.js does it (core/park-life.mjs mirrors its update)', () => {
  const index = readFileSync(new URL('../../waterfront/park-life/index.js', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../core/park-life.mjs', import.meta.url), 'utf8');
  // (the game's lines the core copies as they are: each still the game's, and still the core's)
  for (const line of [
    'const placesFor = ({ acts, low }) => placeGroups(acts ? PLAN : PLAN.filter((p) => !p.act), { low });',
    'scan.age = 0; scan.size = groups.length; scan.x = eye.x; scan.z = eye.z; scan.list = [];',
    'for (const g of scan.list) g.d = Math.sqrt(far2(g));',
    'for (const g of live) g.wasLive = g.live;',
    'for (const g of scan.was) g.live = false;',
    'const player = state.player ?? state.car, onFoot = !!state.onFoot, spot = playerSpot(state), sports = !!state.ride?.sports, speed = Math.abs(state.car?.speed ?? 0);',
    'if (g.stage && g.stageY == null) g.stageY = ground(BANDSHELL.x, BANDSHELL.z) + STAGE.top;',
    'g.late = (g.late ?? 0) + dt;',
    'dt += g.late ?? 0; g.late = 0;',
    'const rx = player ? player.x - g.x : 1e9, rz = player ? player.z - g.z : 1e9, pd = Math.hypot(rx, rz);',
    'const intruder = state.car && !onFoot && !g.act && !g.visit && !g.stage && !spec.path && pd < g.radius + 9;',
    "const stareWanted = intruder || (!onFoot && sports && pd < 34 + g.radius && speed < 16 && spec.stare === 'stop') ? 1 : 0;",
    'g.stare += (stareWanted - g.stare) * (1 - Math.exp(-dt * (stareWanted ? 2.5 : 1.2)));',
    'const fr = spec.frame(g, g.t, g.members);',
    'const target = player ? [rx * c + rz * s, -rx * s + rz * c] : null;',
    'if ((at || m.react > 0.01) && !st.creature && !g.stage) {',
    'const step = m.at && m.react > 0.05 && m.turning > 0 ? 1 - Math.exp(-7 * dt) : 1;',
    'if (at) m.at = step < 1 ? [m.at[0] + (at[0] - m.at[0]) * step, m.at[1] + (at[1] - m.at[1]) * step] : at;',
    'if (r.weight > 0.01) ({ pose, heading } = reactionPose(m, st, r, g.t));',
    'const wx0 = g.x + x * c - z * s, wz0 = g.z + x * s + z * c;',
    "if (m.kind === 'adult' && !st.creature && (intruder || m.back)) {",
    'const w = backOff(m, wx, wz, intruder ? state.car : null, dt, pose);',
    "const grown = m.kind === 'adult' && !m.stroller && !st.creature && !g.stage;",
    'if (state.car && !onFoot && !grown) {',
    'if (cd < 2.8 && cd > 1e-3) { wx += (cx / cd) * (2.8 - cd); wz += (cz / cd) * (2.8 - cd); }',
    'let wh = g.heading + heading, body = null;',
    "const w = m.person ??= { id: 6e6 + g.id * 64 + i, type: 'walker', knockable: true, v: 0, pointsNow: () => m.drawn && pointsOf(m.drawn.j, m.d, m.drawn.at) };",
    'if (w.fall && g.wasLive) {',
    'Object.assign(w.fall.home, { x: wx, z: wz, heading: wh });',
    'body = w.fall.points ?? upright(w, support(g, wx, wz));',
    '} else { w.fall = null; w.x = wx; w.z = wz; w.heading = wh; w.y = support(g, wx, wz); }',
    'if (spot && Math.abs(wx - spot.x) < 70 && Math.abs(wz - spot.z) < 70 && !m.replaced) folks.push(w);',
    "const down = grown && !!m.person?.fall && !/aside|wait/.test(m.person.fall.phase ?? '');",
    'if (down && !m.dropped) m.dropped = { x: wx0, z: wz0, heading: g.heading + heading };',
    'm.moved = [wx - wx0, wz - wz0];',
    'const gy = support(g, wx, wz), wy = gy + (body ? 0 : st.lift ?? 0);',
    "if (m.kind === 'adult' && !st.creature && !pose.ground && !pose.seated && !g.stage) standing.push({ id: 5e6 + g.id * 64 + i, x: wx, y: wy, z: wz, heading: wh, member: m });",
    'const j = e.j && e.g.late ? e.j : e.body ? jointsOf(e.body, m.d, { x: wx, y: wy, z: wz, heading: wh }) : solvePose(m.d, e.pose);',
    'if (m.person) { const at = m.drawn?.at ?? {}; at.x = wx; at.y = wy; at.z = wz; at.heading = wh; m.drawn = { j, at }; }',
    "if (m.kind === 'dog') figures.dog([wx, wy, wz], wh, st.creature, m.look, m.scale ?? 1);",
  ]) {
    assert.ok(index.includes(line), `park-life/index.js: ${line}`);
    if (!line.includes('figures.')) assert.ok(core.includes(line), `core/park-life.mjs no longer copies: ${line}`);
  }
  // (the game's lines the core writes in its own words: each pinned in both)
  for (const [game, mine] of [
    ["const groups = (places ?? placesFor({ acts, low })).map((g) => ({ ...g, t: 40 + rand(g.seed, 'clock') * 300, stare: 0, members: null, live: false }));", "const groups = placesFor({ acts, low }).map((g) => ({ ...g, t: 40 + rand(g.seed, 'clock') * 300, stare: 0, members: null, live: false }));"],
    ['export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, NEAR_FAR_M = 60, SMALL_PROP_M = 120, ACT_NEAR_MAX = 5;', 'liveM: 520, wakeM: 900, nearM: 26, smallPropM: 120, lift: 0.085,'],
    ['const SCAN = 20, SCAN_M = 60;', 'scan: 20, scanM: 60,'],
    ['const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;', 'lazyM: 62, lazyEvery: 3, fartherM: 110, fartherEvery: 5'],
    ['const LIFT = 0.085;', 'lift: 0.085'],
    ["    ?? ground(x, z) + (g.venue === 'concourse' ? CONCOURSE_LIFT : LIFT);", "    ?? ground(x, z) + (g.venue === 'concourse' ? CONCOURSE_LIFT : PARK_LIFE.lift);"],
    ["return { params, low, acts: !low && params.get('busy') !== '0' };", 'const acts = !low;'],
    ['const support = (g, x, z) => g.stage ? g.stageY : (g.visit || g.town ? sidewalk?.(x, z) : null)', 'const support = (g, x, z) => g.stage ? g.stageY : (g.visit || g.town ? sidewalk?.(x, z) : null)'],
    ['if (++scan.age >= SCAN || scan.size !== groups.length || (scan.x - eye.x) ** 2 + (scan.z - eye.z) ** 2 > (SCAN_M / 2) ** 2) {', 'if (++scan.age >= PARK_LIFE.scan || scan.size !== groups.length || (scan.x - eye.x) ** 2 + (scan.z - eye.z) ** 2 > (PARK_LIFE.scanM / 2) ** 2) {'],
    ['for (const g of groups) { const d2 = far2(g); if (d2 < least) least = d2; if (d2 < ((g.liveM ?? LIVE_M) + SCAN_M) ** 2) scan.list.push(g); }', 'for (const g of groups) { const d2 = far2(g); if (d2 < least) least = d2; if (d2 < ((g.liveM ?? PARK_LIFE.liveM) + PARK_LIFE.scanM) ** 2) scan.list.push(g); }'],
    ['if (nearest > WAKE_M) { if (awake) root.visible = false; visitors = []; folks = []; return; }', 'if (nearest > PARK_LIFE.wakeM) {'],
    ['const view = viewOf(camera), live = scan.list.filter((g) => g.d < (g.liveM ?? LIVE_M) && !behind(g, view)).sort((a, b) => a.d - b.d).slice(0, caps.groups);', 'const view = null, live = scan.list.filter((g) => g.d < (g.liveM ?? PARK_LIFE.liveM) && !behind(g, view)).sort((a, b) => a.d - b.d).slice(0, caps.groups);'],
    ['if (l < 0.3) return null; // looking down: everybody can be in the picture', 'const view = null'],
    ['if (!g.act || !view) return false;', 'if (!g.act || !view) return false;'],
    ['return d > BEHIND_M && x * view.dx + z * view.dz < d * PICTURE_COS - (g.radius ?? 0) - 6;', 'return d > 40 && x * view.dx + z * view.dz < d * 0.42 - (g.radius ?? 0) - 6;'],
    ['export const BEHIND_M = 40;', 'return d > 40'],
    ['const PICTURE_COS = 0.42;', 'd * 0.42'],
    ["if (!g.members) g.members = castGroup(g).map((m) => ({ ...m, look: lookLike(m), react: 0, wave: 0 }));", "if (!g.members) g.members = castGroup(g).map((m) => ({ ...m, look: lookLike(m), react: 0, wave: 0 }));"],
    ['if (!low && g.kept && g.d > LAZY_M && g.wasLive && !g.stage && (frame + g.id) % (g.d > FARTHER_M ? FARTHER_EVERY : LAZY_EVERY) && !g.members.some((m) => m.person?.fall)) {', 'if (!low && g.kept && g.d > PARK_LIFE.lazyM && g.wasLive && !g.stage && (frame + g.id) % (g.d > PARK_LIFE.fartherM ? PARK_LIFE.fartherEvery : PARK_LIFE.lazyEvery) && !g.members.some((m) => m.person?.fall)) {'],
    ['g.t = freeze != null ? freeze + (g.t0 ?? (g.t0 = 0)) : g.t + dt * (1 - 0.92 * g.stare);', 'g.t = g.t + dt * (1 - 0.92 * g.stare);'],
    ['const at = heard ?? (g.visit ? null : target);', 'const at = target;'],
    ['m.turning = heard ? 1 : Math.max(0, (m.turning ?? 0) - dt);', 'm.turning = Math.max(0, (m.turning ?? 0) - dt);'],
    ['const r = reactTo(g, m, st, m.at, at ? { onFoot, sports, speed, dt, distance: pd, stare: g.stare, loud: !!heard } : { onFoot: false, away: true, dt, stare: 0 });', 'const r = reactTo(g, m, st, m.at, at ? { onFoot, sports, speed, dt, distance: pd, stare: g.stare, loud: false } : { onFoot: false, away: true, dt, stare: 0 });'],
    ['drawList.push({ g, m, st, pose, wx, wy, y0: wy, wz, wh, gy, i, body, dist: Math.hypot(wx - eye.x, wz - eye.z, wy - eye.y) });', 'drawList.push({ g, m, st, pose, wx, wy, wz, wh, i, body, dist: Math.hypot(wx - eye.x, wz - eye.z, wy - eye.y) });'],
    ['g.kept = g.d > LAZY_M ? { drawn: drawList.slice(from[0]), standing: standing.slice(from[1]), visitors: visitors.slice(from[2]), folks: folks.slice(from[3]) } : null;', 'g.kept = g.d > PARK_LIFE.lazyM ? { drawn: drawList.slice(from[0]), standing: standing.slice(from[1]), folks: folks.slice(from[2]) } : null;'],
    ['else if (e.tape && e.g.late) figures.replay(e.tape);', 'if (!(e.parts && e.g.late)) { recorder.fig.person([wx, wy, wz], wh, j, m.d, m.look); e.parts = recorder.take(); }'],
    ['folks: () => folks,', 'folks: () => folks,'],
  ]) {
    assert.ok(index.includes(game), `park-life/index.js: ${game}`);
    assert.ok(core.includes(mine), `core/park-life.mjs: ${mine}`);
  }
  // (the game's near bodies: the core chooses them as index.js does, core/park-bodies.mjs; the app lifts and poses them)
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const kit = (file) => read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/' + file);
  inOrder(index, ['for (const m of g.members) m.holds = null;', 'if (!low) for (const p of fr.props ?? []) if (p.attach && HELD_UPRIGHT.has(p.type)) g.members[p.attach.m].holds = p.attach.joint;',
    'reach = bodyReach(reach, !onFoot && speed > REACH_FROM, dt);', 'const nearSet = near.choose(skinnedFirst(drawList, low ? NEAR_M : reach, low ? null : view));',
    'const isNear = nearSet.has(e);', 'joints.set(e.m, { j, e, near: isNear });', 'if (isNear) e.wy += near.draw(e, j);',
    'const palm = rec.near ? near.palm(m, name) : null; // (a real body\'s arms are a little longer or shorter than the figure\'s)', 'if (palm) return palm;',
    "if (p.type === 'headphones' && rec.near) {", 'if (rec.near && HELD_UPRIGHT.has(p.type) && near.held(m, p.attach.joint, tmpP, tmpUp)) {',
    "if (p.type === 'cone') tmpP.addScaledVector(tmpUp, 0.05);", 'tmpM.compose(tmpP, tmpQ.setFromUnitVectors(UP, tmpUp), tmpS);',
    'const dy = o[1] - (rec.near ? 0.07 : 0.02);'], 'park-life/index.js near bodies');
  inOrder(core, ['for (const m of g.members) m.holds = null;', 'if (!low) for (const p of fr.props ?? []) if (p.attach && HELD_UPRIGHT.has(p.type)) g.members[p.attach.m].holds = p.attach.joint;',
    'const nearSet = bodies.choose(withBodies ? drawList.filter((e) => grounded(e.g.x, e.g.z)) : [], !onFoot && speed > PARK_BODIES.reachFrom, dt);',
    'const isNear = nearSet.has(e);', 'joints.set(e.m, { j, e, near: isNear });', 'if (isNear) nearJoints.set(e, j);', 'bodies.write(nearJoints);',
    'if (!rec?.near || g.members[p.attach.m].look?.print) return attachFigureProp(p, g, joints);',
    'const kind = HELD_UPRIGHT.has(p.type) && wrist ? BODY_PROP.held : wrist ? BODY_PROP.palm : BODY_PROP.lifted;',
    'const dy = o[1] - (rec.near && !m.look?.print ? 0.07 : 0.02);'], 'core/park-life.mjs near bodies');
  inOrder(read('visionos/core/park-bodies.mjs'), ['export const PARK_BODIES = Object.freeze({ max: 14, nearM: 26, nearFarM: 60, actNearMax: 5, reachFrom: 7, reachMps: 25, close: 12, firstId: 11e6 });', index.match(/^export const bodyReach = .*$/m)[0]], 'core/park-bodies.mjs');
  assert.ok(index.includes("const HELD_UPRIGHT = new Set(['cup', 'cone', 'bottle']);") && read('visionos/core/park-bodies.mjs').includes("export const HELD_UPRIGHT = new Set(['cup', 'cone', 'bottle']);"), 'the props held upright');
  assert.ok(index.includes('export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, NEAR_FAR_M = 60, SMALL_PROP_M = 120, ACT_NEAR_MAX = 5;') && index.includes('near = createNearBodies(root, caps.near, { shoeContact: true });'), 'the game\'s reach and its one pool');
  // (the one string is a kite's, held by the flier, a child: never in a body)
  assert.ok(read('waterfront/park-life/activities.mjs').includes("cast: () => [child('flier'), adult('parent')],") && read('waterfront/park-life/activities.mjs').includes("{ type: 'line', from: { m: 0, joint: 'wrR' }, to: fig8 }],"), 'the kite\'s string in the child\'s hand');
  inOrder(kit('ParkBodyProps.swift'), ['if let cup = CrowdBodyPose.held(body.actor, world: body.world, joint: p.joint) {',
    'if let cone, p.type == cone { at = SIMD3(at.x + cup.up.x * 0.05, at.y + cup.up.y * 0.05, at.z + cup.up.z * 0.05) }',
    'let turn = TumblePose.fromUnitVectors(SIMD3(0, 1, 0), cup.up)', 'return atPalm(p, body)', 'm[10] += body.pose.lift'], 'ParkBodyProps.swift');
  inOrder(kit('DriveLoop.swift'), ['if person.park { posed[person.id] = body }', 'let held = core.parkBodyProps()',
    'parkBodyProps = held.isEmpty ? [] : ParkBodyProps.rows(held, on: posed, cone: parkLife?.props?.firstIndex(of: "cone"))'], 'DriveLoop.swift park bodies');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['let held = model.crowdBodies && nearPeople != nil ? out.parkBodyProps : out.parkBodyFigures',
    'parkProps?.update(held.isEmpty ? out.parkProps : out.parkProps + held, part: out.parkLife?.prop, read: out.parkRead)'], 'DriveSession.swift park props');
  // (the game's lines the core leaves out: the shadows, the loud things, the street events' audiences, the Panhandle)
  for (const line of [
    'const loud = louds.findLast((l) => Math.hypot(l.x - g.x, l.z - g.z) < l.radius + g.radius);',
    'if (g.visit) visitors.push({ id: 5e6 + g.id * 64 + i, x: wx, z: wz, v: 0 });',
    'panhandle.update(eye, lamps.on, state.knocks);',
  ]) assert.ok(index.includes(line), `park-life/index.js: ${line}`);
  const near = readFileSync(new URL('../../waterfront/park-life/near-bodies.js', import.meta.url), 'utf8');
  for (const line of [
    'export const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];',
    "  if (m.kind !== 'adult' || m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater') return null;",
    "  return discoLook(m.seed, outfitOf(m), m.role === 'dancer' || m.hippie === true);",
    "  const plain = m.kind === 'adult' && !(m.sport || m.vest || m.skates || m.role === 'runner' || m.role === 'skater');",
    '  const body = plain ? outfitLook(outfitOf(m)) : null, print = plain ? parkPrint(m) : null;',
    '  if (!body) return lookFor(m, print);',
    '  return print ? { ...lookFor(m, print), skin: body.skin } : body;',
  ]) {
    assert.ok(near.includes(line), `park-life/near-bodies.js: ${line}`);
    assert.ok(core.includes(line), `core/park-life.mjs no longer copies: ${line}`);
  }
  // (since Dec 30 `unseen` behind the loading photo: park life made in that frame, first stepped in the next; the headset has no
  // loading photo, its world made before the drive)
  assert.ok(main.includes('parkLife(scene, terrainGround, dt, camera, { player: walking.player, car: rendered.car, onFoot: Boolean(walking.player), ride: riding?.record?.model, weather, knocks, promenade, sidewalk, unseen: airPhase.settling });'), 'main.js calls park life once a frame with the car');
  assert.ok(index.includes('if (state.unseen) return instance; // (behind the loading photo: their bodies in the next frame, the two together take a tenth of a second)'));
  assert.ok(main.includes('  const sidewalk = (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z);'), 'main.js: the sidewalk the acts stand on');
  // (main.js step: the park's grown-ups among the people the crowd's tumble knocks over; the core hands its own)
  assert.ok(main.includes('promenade.state.others = runClub.people().concat(trailLife.cyclists(), parkLifeCode?.parkFolks() ?? [], crowdFolks(), race?.fans?.() ?? []);'), 'main.js: the crowd\'s others');
  const driveCore = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(driveCore.includes('const sidewalkTop = (x, z) => routeStoneTop(x, z) ?? sides?.stoneTop(x, z) ?? null;') && driveCore.includes('crowd.others = (runClub ? runClub.people() : NO_ONE).concat(trailLife ? trailLife.cyclists() : NO_ONE, parkLife?.folks() ?? NO_ONE, ...placeCrowds.map((c) => c.folks()));'), 'drive-core: the sidewalk and the crowd\'s others');
  const figures = readFileSync(new URL('../../waterfront/park-life/figures.js', import.meta.url), 'utf8');
  // (three's instanced normal: the app turns the figures' normals as this shader chunk does)
  const normal = readFileSync(new URL('../../node_modules/three/src/renderers/shaders/ShaderChunk/defaultnormal_vertex.glsl.js', import.meta.url), 'utf8');
  assert.ok(normal.includes('transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );'), 'three turns an instance\'s normals by its columns over their squared lengths');
  assert.ok(figures.includes("const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });"), 'figures.js: the figure finish');
  assert.ok(figures.includes("const hairMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });"), 'figures.js: the hair finish');
});

test('the park\'s props are still placed as park-life/index.js places them and kept as props.js keeps them (core/park-life.mjs mirrors the placing)', () => {
  const index = readFileSync(new URL('../../waterfront/park-life/index.js', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../core/park-life.mjs', import.meta.url), 'utf8');
  // (the lines the core copies: each still the game's, and still the core's)
  for (const line of [
    "const SMALL_PROPS = new Set(['cup', 'phone', 'sandwich', 'bottle', 'bowl', 'plate', 'watermelon', 'cone', 'ball', 'tennis', 'camera', 'headphones', 'headset', 'taco']);",
    'g.frameProps = fr.props;',
    'for (const p of g.frameProps ?? []) {',
    'if (p.attach) { attachProp(p, g, joints); continue; }',
    'const a = jointWorld(g.members[p.from.m], joints, p.from.joint);',
    'const bx = g.x + p.to[0] * c - p.to[2] * s, bz = g.z + p.to[0] * s + p.to[2] * c;',
    'props.line(a, [bx, support(g, bx, bz) + p.to[1], bz]);',
    'let wx = g.x + p.x * c - p.z * s, wz = g.z + p.x * s + p.z * c;',
    'const rider = p.rider === undefined ? null : g.members[p.rider];',
    'if (rider?.dropped) { const q = rider.dropped; props.add(p.type, q.x, support(g, q.x, q.z) + 0.1, q.z, q.heading, 0, Math.PI / 2, p.s ?? 1, p.color ?? 0); continue; }',
    'if (rider?.moved) { wx += rider.moved[0]; wz += rider.moved[1]; }',
    "props.add(p.type, wx, support(g, wx, wz) + (p.y ?? 0) + (p.type === 'blanket' ? 0.015 : 0), wz, g.heading + (p.yaw ?? 0), p.pitch ?? 0, p.roll ?? 0, p.s ?? 1, p.color ?? (p.kid ?? g.seed % 7));",
    'if (p.attach.foot) {',
    "const an = j[p.attach.joint], to = j[p.attach.foot > 0 ? 'toR' : 'toL'], x = to[0] - an[0], y = to[1] - an[1] + m.d.ankleY * 0.7, z = to[2] - an[2], tip = Math.atan2(y, Math.hypot(x, z));",
    "tmpQ.setFromEuler(tmpE.set(tip, -(e.wh + Math.atan2(x, -z)), 0, 'YXZ'));",
    'tmpP.set(0, -m.d.ankleY, 0).applyQuaternion(tmpQ).add(tmpUp.set(at[0], at[1], at[2]));',
    'return props.addMatrix(p.type, tmpM.compose(tmpP, tmpQ, tmpS), p.color ?? 0);',
    'const { j, e } = rec, c = Math.cos(e.wh), s = Math.sin(e.wh);',
    "if (name === 'wrR' || name === 'wrL') {",
    "const el = j[name === 'wrR' ? 'elR' : 'elL'];",
    'v = [v[0] + (v[0] - el[0]) * 0.3, v[1] + (v[1] - el[1]) * 0.3, v[2] + (v[2] - el[2]) * 0.3];',
    'return [e.wx + v[0] * c - v[2] * s, e.wy + v[1], e.wz + v[0] * s + v[2] * c];',
    'const at = jointWorld(m, joints, p.attach.joint), o = p.attach.offset ?? [0, 0, 0];',
    "if (p.attach.joint === 'head') {",
    'const R = j.Rh, col = (k) => [R[k] * c - R[6 + k] * s, R[3 + k], R[k] * s + R[6 + k] * c];',
    'const height = figureHeadphones(basis, m, at, X, Y, Z);',
    'return props.headphones(basis, height, p.color);',
    'const r = m.d.headR / 0.1;',
    'basis.set(X[0] * r, Y[0] * r, Z[0] * r, at[0] + Y[0] * dy, X[1] * r, Y[1] * r, Z[1] * r, at[1] + Y[1] * dy, X[2] * r, Y[2] * r, Z[2] * r, at[2] + Y[2] * dy, 0, 0, 0, 1);',
    'tmpP.set(at[0] + o[0] * c - o[2] * s, at[1] + o[1], at[2] + o[0] * s + o[2] * c);',
    "tmpQ.setFromEuler(tmpE.set(p.pitch ?? 0, -(e.wh + (p.yaw ?? 0)), p.roll ?? 0, 'YXZ'));",
    "if (p.type === 'bubble') return;",
    'props.addMatrix(p.type, tmpM, p.color ?? 0);',
  ]) {
    assert.ok(index.includes(line), `park-life/index.js: ${line}`);
    assert.ok(core.includes(line), `core/park-life.mjs no longer copies: ${line}`);
  }
  // (a hat 5 cm lower on a body, not on a printed look, which stays the figure on the headset)
  assert.ok(index.includes('const dy = o[1] - (rec.near ? 0.07 : 0.02);') && core.includes('const dy = o[1] - (rec.near && !m.look?.print ? 0.07 : 0.02);'), 'a hat on a body');
  // (the game's branches the core hands the app: headphones (not carried) and a closed hand on a near, skinned body; the park test pins them)
  assert.ok(index.includes("if (p.type === 'headphones' && rec.near) {"), 'park-life/index.js: the near bodies\' headphones');
  assert.ok(index.includes('if (rec.near && HELD_UPRIGHT.has(p.type) && near.held(m, p.attach.joint, tmpP, tmpUp)) {'), 'park-life/index.js: the near bodies\' held cups');
  assert.ok(index.includes('export const LIVE_M = 520, WAKE_M = 900, NEAR_M = 26, NEAR_FAR_M = 60, SMALL_PROP_M = 120, ACT_NEAR_MAX = 5;'), 'park-life/index.js: small props past 120 m');
  // (props.js: the core runs its own methods with recording stand-ins for the meshes these lines fill)
  const props = readFileSync(new URL('../../waterfront/park-life/props.js', import.meta.url), 'utf8');
  for (const line of [
    "const GLOW = new Set(['headphones']);",
    "const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05, side: T.DoubleSide });",
    "const cap = type === 'cup' ? 64 : type === 'djembe' ? 24 : 48;",
    'mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);',
    'this.kinds[type] = { mesh, n: 0, cap };',
    'this.board = new T.InstancedMesh(new T.PlaneGeometry(0.86, 0.66).rotateY(Math.PI), new T.MeshStandardMaterial({ map: chart, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 }), 8);',
    'this.bubbles = new T.InstancedMesh(new T.IcosahedronGeometry(1, 3), film, 64);',
    "this.lines = new T.LineSegments(this.lineGeo, new T.LineBasicMaterial({ color: 0xf6f2e8, transparent: true, opacity: 0.8 }));",
    'this.bubbles.setMatrixAt(this.nb++, this.m);',
    'this.board.setMatrixAt(this.nboard++, this.m.clone().multiply(b));',
    'if (this.nline >= 16) return;',
    "const arr = this.lineGeo.getAttribute('position').array, o = this.nline * 6;",
    'e.mesh.setMatrixAt(e.n, matrix);',
    "if (list) { const c = new T.Color(list[tint % list.length]); e.mesh.instanceColor.setXYZ(e.n, c.r, c.g, c.b); }",
    'export const PROP_TYPES = Object.keys(SHAPES);',
  ]) assert.ok(props.includes(line), `park-life/props.js: ${line}`);
});

test('Marina Green\'s kites are still flown as marina-boulevard/index.js flies them (core/kites.mjs mirrors createKites\' update and the boulevard\'s)', () => {
  const index = readFileSync(new URL('../../waterfront/marina-boulevard/index.js', import.meta.url), 'utf8');
  const core = readFileSync(new URL('../core/kites.mjs', import.meta.url), 'utf8');
  // (the lines the core copies: each still the game's, and still the core's)
  for (const line of [
    'const ax = pose.anchor[0], ay = gy + .34, az = pose.anchor[1];',
    'const at = (u) => { const sag = kite.line * .05 * 4 * u * (1 - u); return [ax + (pose.x - ax) * u, ay + (gy + pose.y - ay) * u - sag, az + (pose.z - az) * u]; };',
    'down.set(WIND[0] * .55, -.78, WIND[1] * .55).normalize();',
    'const wave = Math.sin(j * .9 - t * 5.2 + tail.phase) * .1 * j * step + Math.sin(j * .35 - t * 1.9 + tail.phase) * .06 * j * step;',
    'const x = local.x + down.x * j * step - WIND[1] * wave, y = local.y + down.y * j * step, z = local.z + down.z * j * step + WIND[0] * wave;',
  ]) {
    assert.ok(index.includes(line), `marina-boulevard/index.js: ${line}`);
    assert.ok(core.includes(line), `core/kites.mjs no longer copies: ${line}`);
  }
  // (the game's lines that the core writes in its own words: each pinned in both)
  for (const [game, mine] of [
    ['const anchor = kitePose(kite, i, 0).anchor, gy = ground(anchor[0], anchor[1]) + .3;', 'gy: ground(...kitePose(kite, i, 0).anchor) + 0.3'],
    ['mesh.position.set(pose.x, gy + pose.y, pose.z);', 's.position = [pose.x, gy + pose.y, pose.z];'],
    ["mesh.rotation.copy(euler.set(pose.pitch, pose.yaw + Math.PI, pose.roll, 'YXZ'));", "euler.set(pose.pitch, pose.yaw + Math.PI, pose.roll, 'YXZ');"],
    ['for (let j = 0; j < SEGMENTS; j++) linePositions.set([...at(j / SEGMENTS), ...at((j + 1) / SEGMENTS)], (i * SEGMENTS + j) * 6);', 's.line = Array.from({ length: KITE_SEGMENTS + 1 }, (_, j) => at(j / KITE_SEGMENTS));'],
    ["local.set(tail.side * .3 * s, kite.kind === 'delta' ? -.28 * s : -.62 * s, 0).applyEuler(mesh.rotation).add(mesh.position);", "local.set(tail.side * .3 * s, kite.kind === 'delta' ? -.28 * s : -.62 * s, 0).applyEuler(k.euler).add(new Vector3(...k.position));"],
    ['tailArray.set([x, y + width, z, x, y - width, z], (tail.first + j * 2) * 3);', 'tail.nodes.set([x, y, z], j * 3);'],
    ['tails.push({ kite, owner: i, side: count === 2 ? (k ? 1 : -1) : 0, nodes, first, phase: i * 1.7 + k });', 'tails.push({ owner: i, side: count === 2 ? (k ? 1 : -1) : 0, nodes, phase: i * 1.7 + k,'],
    ["tailGeometry.setAttribute('normal', new T.Float32BufferAttribute(tailPositions.map((v, n) => (n % 3 === 1 ? .35 : n % 3 === 0 ? -WIND[1] : WIND[0])), 3));", 'export const TAIL_NORMAL = Object.freeze([-WIND[1], 0.35, WIND[0]]);'],
    ['const step = kite.tail / (tail.nodes - 1), width = Math.max(.07, s * .045);', 'const step = kite.tail / (KITE_TAIL_NODES - 1), width = Math.max(.07, s * .045);'],
    ['const count = kite.kind === \'delta\' ? 2 : kite.tail ? 1 : 0, nodes = 12;', 'const count = kite.kind === \'delta\' ? 2 : kite.tail ? 1 : 0, nodes = KITE_TAIL_NODES;'],
    ['const colour = rgb(kite.colors[(j >> 1) % kite.colors.length]);', 'colours: Array.from({ length: nodes }, (_, j) => kite.colors[(j >> 1) % kite.colors.length]) });'],
    ['const pose = kitePose(kite, i, t); poses[i] = pose;', 'const pose = kitePose(kite, i, t);'],
  ]) {
    assert.ok(index.includes(game), `marina-boulevard/index.js: ${game}`);
    assert.ok(core.includes(mine), `core/kites.mjs: ${mine}`);
  }
  assert.ok(index.includes('const stake = new Builder(), SEGMENTS = 8;') && core.includes('export const KITE_SEGMENTS = 8;'));
  assert.ok(core.includes('export const KITE_TAIL_NODES = 12;'));
  // (the boulevard's update: flying within 1,700 m of the Green's centre, not at night, at most 40 updates a second;
  // made unless the quality is low; the glow by weather; main.js updates it with the camera once a frame)
  for (const line of [
    'const kites = low ? null : createKites(root, ground);',
    "let weather = 'clear', lastKites = -1;",
    'const centre = [-4000, -1215];',
    "const flying = weather !== 'night' && Math.hypot(viewer.x - centre[0], viewer.z - centre[1]) < 1700;",
    'if (now - lastKites < 1 / 40) return;',
    'lastKites = now; kites.update(now);',
    "kites?.setGlow(id === 'dusk' || id === 'blue-hour' ? .18 : id === 'fog' ? .22 : .3);",
    'const glow = { value: .3 };',
    'const ground = (x, z) => roadGround(world, x, z);',
  ]) assert.ok(index.includes(line), `marina-boulevard/index.js: ${line}`);
  assert.ok(core.includes('export const KITES_VIEW = Object.freeze({ centre: [-4000, -1215], reachM: 1700, every: 1 / 40 });'));
  assert.ok(core.includes('let last = -1, flying = false, updated = false;'));
  assert.ok(read('waterfront/main.js').includes('marinaHouses?.update(camera.position);'), 'main.js updates the boulevard with the camera');
  assert.ok(read('waterfront/marina-houses/index.js').includes("const boulevard=BOULEVARD.fine&&typeof document!=='undefined'?createMarinaBoulevard(scene,world,{lots,quality}):null;"));
  assert.ok(read('waterfront/marina-houses/boulevard-options.mjs').includes('  fine: true,'), 'the boulevard (and its kites) is made');
  // (the drive steps them with its scenic clock, the cab for the camera)
  const drive = read('visionos/core/drive-core.mjs');
  assert.ok(drive.includes('kites?.step(scenic * DT, { x: car.x, z: car.z });') && drive.includes('const kites = harness ? null : createKites({ ground });'));
});

test('the grass blades near the cab are still kept, bent and coloured as blades.js does it (core/grass-blades.mjs and GrassBlades.swift carry its sums)', async () => {
  const blades = read('waterfront/landscape/blades.js'), turf = read('waterfront/landscape/turf.mjs'), coastal = read('waterfront/landscape/coastal-shader.mjs');
  const mirror = read('visionos/core/grass-blades.mjs'), swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/GrassBlades.swift');
  const { BLADE_EDITS, BLADE_EXPORTS } = await import('../tools/capture-turf-tufts.mjs');
  // (the capture's edits to blades.js in the page: each still in it once; the pieces it hands out still its own)
  for (const [name, [from]] of Object.entries(BLADE_EDITS)) assert.equal(blades.split(from).length - 1, 1, `blades.js: the capture's "${name}" edit`);
  for (const name of ['createBladeField', 'BLADE_QUALITY', 'tuftGeometry', 'REBUILD_M', 'KEEP_M', 'CHUNK_M', 'TUFT_STRIDE', 'chunkTufts', 'keepAt']) {
    assert.ok(BLADE_EXPORTS.includes(name) && new RegExp(`\\b${name}\\b`).test(blades), `blades.js: ${name}`);
  }
  // (the vertex shader's lines, each as the game has it and as the JavaScript and the Swift write it)
  for (const [game, js, kit] of [
    ['float grassYaw = tuftA.w + blade.z;', 'const grassYaw = yaw + byaw, cy = Math.cos(grassYaw), sy = Math.sin(grassYaw);', 'let grassYaw = yaw + byaw, cy = cos(grassYaw), sy = sin(grassYaw)'],
    ['vec3 objectNormal = normalize( vec3( sin( grassYaw ), 1.7, cos( grassYaw ) ) );', 'const nl = Math.hypot(Math.sin(grassYaw), 1.7, Math.cos(grassYaw));', 'let n = simd_normalize(SIMD3(sin(grassYaw), 1.7, cos(grassYaw)))'],
    ['float dCar = length(vec3(root.xz - grassFocus.xy, max(0.0, cameraPosition.y - root.y - 3.0)));', 'const dCar = Math.hypot(root[0] - focus.x, root[2] - focus.z, Math.max(0, eye[1] - root[1] - 3));', 'let carX = root.x - focus.x, carZ = root.z - focus.z, carY = max(0, eye.y - root.y - 3)'],
    ['float keep = min( 2.0, 1.25 * pow( grassKeep.x / max( dCar, 0.01 ), grassKeep.y ) );', 'const keepNow = Math.min(2, 1.25 * Math.pow(keep[0] / Math.max(dCar, 0.01), keep[1]));', 'let keepNow = min(2, 1.25 * pow(spec.near / max(dCar, 0.01), spec.power))'],
    ['float alive = ( 1.0 - smoothstep( keep * 0.8, keep, tuftB.z ) ) * ( 1.0 - smoothstep( grassKeep.z * 0.82, grassKeep.z, dCar ) );', 'const alive = (1 - smoothstep(keepNow * 0.8, keepNow, tuftB[2])) * (1 - smoothstep(keep[2] * 0.82, keep[2], dCar));', 'let alive = (1 - smoothstep(keepNow * 0.8, keepNow, rank)) * (1 - smoothstep(spec.radius * 0.82, spec.radius, dCar))'],
    ['vec2 rel = root.xz - grassFocus.xy;', 'const rel = [root[0] - focus.x, root[2] - focus.z];', 'let rel = SIMD2(carX, carZ)'],
    ['vec2 ahead = vec2( sin( grassFocus.z ), - cos( grassFocus.z ) );', 'const ahead = [Math.sin(focus.heading), -Math.cos(focus.heading)], across = [-ahead[1], ahead[0]];', 'let ahead = SIMD2(sin(focus.heading), -cos(focus.heading)), across = SIMD2(-ahead.y, ahead.x)'],
    ['vec2 across = vec2( - ahead.y, ahead.x );', 'across = [-ahead[1], ahead[0]]', 'across = SIMD2(-ahead.y, ahead.x)'],
    ['float under = ( 1.0 - smoothstep( 2.1, 2.6, abs( dot( rel, ahead ) ) ) ) * ( 1.0 - smoothstep( 0.8, 1.1, abs( dot( rel, across ) ) ) );', 'const under = (1 - smoothstep(2.1, 2.6, Math.abs(rel[0] * ahead[0] + rel[1] * ahead[1]))) * (1 - smoothstep(0.8, 1.1, Math.abs(rel[0] * across[0] + rel[1] * across[1])));', 'let under = (1 - smoothstep(2.1, 2.6, abs(simd_dot(rel, ahead)))) * (1 - smoothstep(0.8, 1.1, abs(simd_dot(rel, across))))'],
    ['float bladeH = tuftB.x * blade.w * alive * ( 1.0 - 0.75 * under );', 'const bladeH = tuftB[0] * bh * alive * (1 - 0.75 * under);', 'let bladeH = height * bh * alive * (1 - 0.75 * under)'],
    ['float dCam = distance( cameraPosition, root );', 'const dCam = Math.hypot(eye[0] - root[0], eye[1] - root[1], eye[2] - root[2]);', 'let dCam = simd_length(toEye)'],
    ['float bladeW = tuftB.y * max( 0.55, dCam / 9.0 ) * step( 0.002, bladeH );', 'const bladeW = tuftB[1] * Math.max(0.55, dCam / 9) * (bladeH < 0.002 ? 0 : 1);', 'guard bladeH >= 0.002,'],
    ['float bladeW = tuftB.y * max( 0.55, dCam / 9.0 ) * step( 0.002, bladeH );', 'const bladeW = tuftB[1] * Math.max(0.55, dCam / 9) * (bladeH < 0.002 ? 0 : 1);', 'let bladeW = width * max(0.55, dCam / 9)'],
    ['float spread = clamp( 0.85 + tuftB.x * 2.2, 0.9, 1.5 ) * min( 1.0, alive * 3.0 );', 'const spread = clamp(0.85 + tuftB[0] * 2.2, 0.9, 1.5) * Math.min(1, alive * 3);', 'let spread = min(max(0.85 + height * 2.2, 0.9), 1.5) * min(1, alive * 3)'],
    ['float lean = bladeLean * ( 0.6 + tuftB.x * 2.0 ) + tuftB.w * 0.5 + under * 1.4;', 'const lean = b.lean * (0.6 + tuftB[0] * 2) + tuftB[3] * 0.5 + under * 1.4;', 'let lean = Double(blade.lean) * (0.6 + height * 2) + tuftLean * 0.5 + under * 1.4'],
    ['vec3 local = vec3( position.x * bladeW, t * bladeH, lean * t * t * bladeH );', 'const local = [px * bladeW, t * bladeH, lean * t * t * bladeH];', 'let lx = px * bladeW, lz = lean * t * t * bladeH'],
    ['local.y *= inversesqrt( 1.0 + lean * lean * t * t );', 'local[1] *= 1 / Math.sqrt(1 + lean * lean * t * t);', 'let ly = t * bladeH / (1 + lean * lean * t * t).squareRoot()'],
    ['float wave = sin( dot( root.xz, vec2( 0.23, 0.09 ) ) - grassFocus.w * 1.7 ) * 0.6', 'const wave0 = root[0] * 0.23 + root[2] * 0.09 - seconds * 1.7, wave1 = root[0] * 0.06 + root[2] * 0.31 - seconds * 2.9;', 'let wave0 = root.x * 0.23 + root.z * 0.09 - seconds * 1.7, wave1 = root.x * 0.06 + root.z * 0.31 - seconds * 2.9'],
    ['+ sin( dot( root.xz, vec2( 0.06, 0.31 ) ) - grassFocus.w * 2.9 + blade.z ) * 0.4;', 'const wave = Math.sin(wave0) * 0.6 + Math.sin(wave1 + byaw) * 0.4;', 'let wave = sin(wave0) * 0.6 + sin(wave1 + byaw) * 0.4'],
    ['vec2 sway = vec2( 0.93, 0.36 ) * ( 0.35 + 0.65 * wave ) * t * t * bladeH * 0.32;', 'const sway = 0.35 + 0.65 * wave, sx = 0.93 * sway * t * t * bladeH * 0.32, sz = 0.36 * sway * t * t * bladeH * 0.32;', 'let sway = (0.35 + 0.65 * wave) * bladeH * 0.32'],
    ['vec2 offset = vec2( ct * blade.x + st * blade.y, - st * blade.x + ct * blade.y ) * spread;', 'const offset = [(ct * bx + st * bz) * spread, (-st * bx + ct * bz) * spread];', 'let offsetX = (ct * bx + st * bz) * spread, offsetZ = (-st * bx + ct * bz) * spread'],
    ['+ vec3( cy * local.x + sy * local.z + sway.x, local.y, - sy * local.x + cy * local.z + sway.y );', 'positions.push(root[0] + offset[0] + cy * local[0] + sy * local[2] + sx, root[1] + local[1], root[2] + offset[1] - sy * local[0] + cy * local[2] + sz);', 'let wx = root.x + offsetX + cy * lx + sy * lz + 0.93 * swayT - origin.x'],
    ['vGrassVar = fract( tuftB.z * 37.0 + blade.z * 0.61 );', 'export const bladeVariation = (rank, bladeYaw) => fract(rank * 37 + bladeYaw * 0.61);', 'let variation = (rank * 37 + byaw * 0.61) - (rank * 37 + byaw * 0.61).rounded(.down)'],
  ]) {
    assert.ok(blades.includes(game), `blades.js: ${game}`);
    assert.ok(mirror.includes(js), `core/grass-blades.mjs: ${js}`);
    assert.ok(swift.includes(kit), `GrassBlades.swift: ${kit}`);
  }
  // (the fragment shader's colour and light, and the turf colour it reads: in the JavaScript the scene's picture is made by;
  // a coastal tuft's, `park` 0: the park lawns' blades, park-blades.js, are not on the drive)
  for (const [game, js] of [
    ['vec3 leafColor = park ? lawnOlive( abs( vGrass ), 0.0 ) : turfColor( vGrass, dot( vGrass, vec3( 0.2126, 0.7152, 0.0722 ) ) );', 'return turfColor(c, c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2]);'],
    ['vec3 grassRoot = leafColor * ( park ? vec3( 0.86, 0.9, 0.84 ) : vec3( 0.72, 0.79, 0.71 ) );', 'const root = [leaf[0] * 0.72, leaf[1] * 0.79, leaf[2] * 0.71];'],
    ['vec3 grassTip = leafColor * mix( park ? vec3( 1.2, 1.24, 0.96 ) : vec3( 1.08, 1.28, 0.98 ), vec3( 1.62, 1.44, 0.88 ), vGrassVar );', 'const tipTint = [mix(1.08, 1.62, variation), mix(1.28, 1.44, variation), mix(0.98, 0.88, variation)];'],
    ['diffuseColor.rgb = mix( grassRoot, grassTip, smoothstep( 0.0, 0.85, vGrassT ) ) * ( 0.86 + 0.28 * vGrassVar ) * ( 1.0 - 0.14 * grassWet );', 'const s = smoothstep(0, 0.85, t), shade = (0.86 + 0.28 * variation) * (1 - 0.14 * wet);'],
  ]) {
    assert.ok(blades.includes(game), `blades.js: ${game}`);
    assert.ok(mirror.includes(js), `core/grass-blades.mjs: ${js}`);
  }
  assert.ok(mirror.includes('export const LUMA = Object.freeze([0.2126, 0.7152, 0.0722]);'));
  for (const [game, js] of [
    ['float dry = smoothstep( -0.09, 0.055, photo.r - photo.g );', 'const dry = smoothstep(-0.09, 0.055, photo[0] - photo[1]);'],
    ['vec3 leaf = mix( vec3( 0.32, 0.94, 0.21 ), vec3( 0.42, 0.83, 0.185 ), dry );', 'const leaf = [mix(0.32, 0.42, dry), mix(0.94, 0.83, dry), mix(0.21, 0.185, dry)];'],
    ['return mix( leaf * min( luma, 0.26 ), photo, 0.34 );', 'const m = Math.min(luma, 0.26);'],
    ['return mix( leaf * min( luma, 0.26 ), photo, 0.34 );', 'return [0, 1, 2].map((k) => mix(leaf[k] * m, photo[k], 0.34));'],
  ]) {
    assert.ok(coastal.includes(game), `coastal-shader.mjs TURF_COLOR: ${game}`);
    assert.ok(mirror.includes(js), `core/grass-blades.mjs: ${js}`);
  }
  // (the finish: rough .88, no metal, both sides; its specular light off)
  assert.ok(blades.includes("const material = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0, side: T.DoubleSide });"));
  assert.ok(blades.includes('reflectedLight.directSpecular *= 0.0;') && blades.includes('reflectedLight.indirectSpecular *= 0.0;'));
  assert.ok(read('visionos/tools/grass-scene.mjs').includes('export const GRASS_FINISH = Object.freeze({ roughness: 0.88, metallic: 0, specular: 0 });'));
  // (the field: its settings, which chunks it wants, what it keeps of each, and when it makes its list again; GrassField's lines)
  for (const [game, kit] of [
    ['high: Object.freeze({ radius: 40, near: 4.5, power: 1.9, capacity: 14000, budgetMs: 2.5 }),', null],
    ['const REBUILD_M = 1;', null],
    ['const KEEP_M = 48;', null],
    ['const r = spec.radius + CHUNK_M;', 'let r = scene.spec.radius + size, reach = scene.spec.radius + scene.rebuildM'],
    ['if (!boxWithin(raster.bounds, x, z, r)) continue;', 'guard (bx * bx + bz * bz).squareRoot() <= r else { continue }'],
    ['for (let cx = Math.floor(Math.max(x0, x - r) / CHUNK_M); cx <= Math.floor(Math.min(x1, x + r) / CHUNK_M); cx++)', 'let cx0 = Int((max(b[0], x - r) / size).rounded(.down)), cx1 = Int((min(b[2], x + r) / size).rounded(.down))'],
    ['for (let cz = Math.floor(Math.max(z0, z - r) / CHUNK_M); cz <= Math.floor(Math.min(z1, z + r) / CHUNK_M); cz++) {', 'let cz0 = Int((max(b[1], z - r) / size).rounded(.down)), cz1 = Int((min(b[3], z + r) / size).rounded(.down))'],
    ["if (d <= spec.radius + REBUILD_M) out.push({ key: raster.site.id + ':' + cx + ',' + cz, raster, cx, cz, d });", 'if d <= reach { out.append((Want(key: GrassChunkKey(raster: index, cx: cx, cz: cz), d: d), out.count)) }'],
    ['return out.sort((a, b) => a.d - b.d);', 'out.sort { a, b in a.want.d != b.want.d ? a.want.d < b.want.d : a.order < b.order }'],
    ['if (!chunk || !chunk.data.length) continue;', 'guard let chunk = tufts.chunks[want.key], chunk.count > 0 else { continue }'],
    ['const prefix = keptCount(data, keepAt(Math.max(0, want.d - REBUILD_M), spec.near, spec.power));', 'let prefix = keptCount(chunk, below: Self.keepAt(max(0, want.d - rebuild), near: spec.near, power: spec.power))'],
    ['if (keepAt(want.d + CHUNK_M * Math.SQRT2 + REBUILD_M, spec.near, spec.power) >= 1) {', 'if Self.keepAt(want.d + scene.chunkM * 2.0.squareRoot() + rebuild, near: spec.near, power: spec.power) >= 1 {'],
    ['const count = Math.min(prefix, spec.capacity - n);', 'let count = min(prefix, spec.capacity - out.count)'],
    ['for (let i = 0; i < prefix && n < spec.capacity; i++) {', 'while i < prefix && out.count < spec.capacity {'],
    ['if (data[o + 6] >= keepAt(Math.max(0, d - REBUILD_M), spec.near, spec.power) || d > spec.radius + REBUILD_M) continue;', 'let gone = Double(t.rank) >= Self.keepAt(max(0, d - rebuild), near: spec.near, power: spec.power) || d > spec.radius + rebuild'],
    ['if (n >= spec.capacity) break;', 'if out.count >= spec.capacity { break }'],
    ['if (Number.isFinite(eyeY) && eyeY - ground(focus.x, focus.z) > spec.radius + 8) {', 'if let eyeY, let ground, eyeY - ground > scene.spec.radius + 8 {'],
    ['if (chunks.has(want.key)) continue;', 'for want in list where cached[want.key] == nil {'],
    ['if (chunkDistance(chunk.cx, chunk.cz, focus.x, focus.z) > spec.radius + KEEP_M) chunks.delete(key);', 'cached = cached.filter { Self.chunkDistance($0.value.cx, $0.value.cz, x, z, size: scene.chunkM) <= keep }'],
    ['if (dirty || Math.hypot(focus.x - built.x, focus.z - built.z) > REBUILD_M) {', 'guard dirty || moved > scene.rebuildM else { return false }'],
  ]) {
    assert.ok(blades.includes(game), `blades.js: ${game}`);
    if (kit) assert.ok(swift.includes(kit), `GrassBlades.swift: ${kit}`);
  }
  for (const [game, kit] of [
    ['return Math.min(2, 1.25 * Math.pow(near / Math.max(distance, 0.01), power));', 'min(2, 1.25 * pow(near / max(distance, 0.01), power))'],
    ['return Math.hypot(Math.max(ax - x, 0, x - ax - CHUNK_M), Math.max(az - z, 0, z - az - CHUNK_M));', 'let dx = max(ax - x, 0, x - ax - size), dz = max(az - z, 0, z - az - size)'],
    ['if (data[mid * TUFT_STRIDE + 6] < keep) lo = mid + 1;', 'if Double(tufts.tufts[chunk.first + mid].rank) < keep { lo = mid + 1 } else { hi = mid }'],
    ['return Math.hypot(Math.max(bounds[0] - x, 0, x - bounds[2]), Math.max(bounds[1] - z, 0, z - bounds[3])) <= r;', 'let bx = max(b[0] - x, 0, x - b[2]), bz = max(b[1] - z, 0, z - b[3])'],
  ]) {
    assert.ok(turf.includes(game), `turf.mjs: ${game}`);
    assert.ok(swift.includes(kit), `GrassBlades.swift: ${kit}`);
  }
  // (main.js steps the coastal ground, and its field, with the car once a frame; the app with the cab)
  assert.ok(main.includes('groundCover.update(sceneryViewer,camera.position.y);'));
  assert.ok(main.includes("const sceneFocus = mode === 'flight' ? flight.pose : walking.player ?? car;"));
  assert.ok(read('waterfront/landscape/ground.js').includes('field.update(car, performance.now() / 1000, eyeY);'));
  assert.ok(read('waterfront/landscape/ground.js').includes("const field = createBladeField(scene, { ground, quality: low ? 'low' : 'high', wet: fcUniforms.fcWet });"));
  assert.ok(read('visionos/FogCityVision/Sources/DriveSession.swift').includes('grassBlades?.update(x: out.frame[.x], z: out.frame[.z], heading: out.frame[.heading], groundY: out.frame[.y], eye: e)'));
});

test('the coastal lawns\' thatch is still darkened among the blades as coastal-shader.mjs does it (core/thatch-shade.mjs and ThatchShade.swift carry its sums)', async () => {
  const coastal = read('waterfront/landscape/coastal-shader.mjs'), ground = read('waterfront/landscape/ground.js'), blades = read('waterfront/landscape/blades.js');
  const mirror = read('visionos/core/thatch-shade.mjs'), swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/ThatchShade.swift');
  const { THATCH_SHADE, THATCH_NEAR } = await import('../core/thatch-shade.mjs');
  // (the shader's two lines, its weight and its shade, each once; the mirror's and the kit's sums of them)
  const among = 'float amongBlades = 1.0 - smoothstep( grassKeep.z * 0.35, grassKeep.z, distance( coastXZ, grassFocus.xy ) );';
  const shade = 'diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.7, 0.76, 0.66 ), turf * amongBlades );';
  for (const line of [among, shade]) assert.equal(coastal.split(line).length - 1, 1, line);
  assert.equal(THATCH_NEAR, Number(/grassKeep\.z \* ([\d.]+), grassKeep\.z/.exec(among)[1]));
  assert.deepEqual(THATCH_SHADE, /vec3\( ([\d.]+), ([\d.]+), ([\d.]+) \), turf \* amongBlades/.exec(shade).slice(1).map(Number));
  assert.ok(mirror.includes('return 1 - smoothstep(radius * THATCH_NEAR, radius, distance);'));
  assert.ok(swift.includes('1 - Self.smoothstep(scene.radius * scene.near, scene.radius, distance)'));
  // (the turf the shade weighs: the turf raster less the shore, the coastal capture's second drawing)
  assert.ok(coastal.includes('float turf = texture2D( turfMap, vec2( vMapUv.x, 1.0 - vMapUv.y ) ).r * ( 1.0 - shore );'));
  // (coastXZ is the mesh's own x, z, and the mesh stands at the city's origin: the cab's own metres)
  assert.ok(coastal.includes("const VERTEX_BEGIN = 'coastXZ = position.xz;"));
  assert.ok(ground.includes('const mesh = new T.Mesh(yield* groundPatchSteps(site.spec, ground), material(texture, turf));') && ground.includes('scene.add(mesh);'));
  // (the focus and radius are the blade field's: the cab each frame, the field's radius)
  assert.ok(blades.includes('grassKeep: { value: new T.Vector3(spec.near, spec.power, spec.radius) },'));
  assert.ok(blades.includes('uniforms.grassFocus.value.set(focus.x, focus.z, focus.heading ?? 0, seconds);'));
  assert.ok(ground.includes('Object.assign(shader.uniforms, field.uniforms, {'));
  // (the lattice the layer is cut from: ground.js's sites laid by patch.mjs, 10 m cells, those where the ground is not
  // flat in parts of 2.5 m, every triangle on the same diagonal; the layer's lattice is the parts')
  const patch = read('waterfront/landscape/patch.mjs'), { PATCH_CELL, PATCH_PARTS } = await import('../../waterfront/landscape/patch.mjs'), { LATTICE_M } = await import('../core/thatch-shade.mjs');
  assert.ok(ground.includes("import { patchSteps, patchTop } from './patch.mjs';"));
  assert.equal(LATTICE_M, PATCH_CELL / PATCH_PARTS);
  assert.ok(patch.includes('if (!inParts(ix, iz)) { indices.push(a, c, b, b, c, d); continue; }'));
  assert.ok(patch.includes('for (let j = 0; j < PATCH_PARTS; j++) for (let i = 0; i < PATCH_PARTS; i++) indices.push(point(i, j), point(i, j + 1), point(i + 1, j), point(i + 1, j), point(i, j + 1), point(i + 1, j + 1));'));
  assert.ok(patch.includes('const between = (a, b, c, d, u, v) => u + v <= 1 ? a * (1 - u - v) + b * u + c * v : d * (u + v - 1) + c * (1 - u) + b * (1 - v);'));
  assert.ok(read('visionos/FogCityVision/Sources/DriveSession.swift').includes('thatchShade?.update(x: out.frame[.x], z: out.frame[.z], groundY: out.frame[.y])'));
});

test('the Marina trail\'s paving is still painted in its own shader and its bike symbols still stand unnamed, as the scenery capture takes them', async () => {
  const view = read('waterfront/marina-trail/view.js');
  const { TRAIL_PAVING, TRAIL_MARKS, TRAIL_READOUT } = await import('../tools/capture-scenery.mjs');
  // (the paving's pieces, by the name the capture reads them by, in the trail's own uvs: across the width, 7.5 m along)
  assert.ok(view.includes(`mesh.name = '${TRAIL_PAVING}';`));
  // (since Dec 30 paving.mjs pavingPiece makes the pieces, the asphalt's picture going on down the two sides; the capture takes them as drawn)
  assert.ok(view.includes("import { pavingPiece } from './paving.mjs';") && view.includes('const { vertices, uv, indices } = pavingPiece(trail, sections, start, Math.min(start + piece, sections.count));'));
  assert.ok(read('waterfront/marina-trail/paving.mjs').includes('uv.push((offset + Math.sign(offset) * (top - y)) / TRAIL_WIDTH + 0.5, s / 7.5);'));
  // (its shader paints in place of the scan's include: the capture reads the colour out at the next include but one)
  assert.ok(view.includes("shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>"));
  assert.ok(view.includes('diffuseColor.rgb = mix(diffuseColor.rgb*1.16,wornPaint,stripe*run*.86);`);'));
  assert.ok(view.includes('float cycle = abs(fract(uv.y-.22+.5)-.5)*7.5;'));
  assert.ok(view.includes('float stripe = 1. - smoothstep(.042-aa,.042+aa,edge);'));
  assert.equal(TRAIL_READOUT.fragment[0], '#include <alphamap_fragment>');
  // (the symbols: one instanced plane of their size, added with no name, see-through, cut, without depth writes)
  assert.ok(view.includes(`new T.PlaneGeometry(${TRAIL_MARKS.plane[0]}, ${TRAIL_MARKS.plane[1]}),`));
  assert.ok(view.includes('  symbols.computeBoundingSphere();\n  scene.add(symbols);'));
  assert.ok(!/symbols\.name\s*=/.test(view), 'the symbols still have no name of their own');
  assert.ok(view.includes('    transparent: true,\n    alphaTest: 0.12,\n    roughness: 0.9,\n    depthWrite: false,'));
  // (the riders are the trail's moving part: left out of the capture by their group's name)
  assert.ok(view.includes("group.name = 'waterfront:bicycles';"));
});

test('the Marina trail\'s riders still ride and take their bikes as view.js and motion.mjs ride them, and pedal as bikes.js poses them (core/trail-life.mjs, cyclist-pose.mjs and TrailRiders.swift mirror them)', () => {
  const view = read('waterfront/marina-trail/view.js'), bikes = read('waterfront/marina-trail/bikes.js'), alignment = read('waterfront/marina-trail/alignment.mjs');
  // (makeSections moved out of view.js on Dec 24: the drawn paving, the bicycles and the shoes on the path all read it)
  const sectionsFile = read('waterfront/marina-trail/sections.mjs');
  const core = read('visionos/core/trail-life.mjs'), pose = read('visionos/tools/cyclist-pose.mjs'), swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/TrailRiders.swift');
  // (view.js update, its riders and pool: each line still the game's, and still the core's)
  for (const line of [
    'const distance = Math.hypot(r.x - camera.x, r.z - camera.z);',
    'Math.sign(speed - r.speed) * Math.min(Math.abs(speed - r.speed), dt * (speed < r.speed ? 3.6 : 1.2));',
    'advanceRider(trail, r, dt);',
    'nearby.sort((a, b) => a.distance - b.distance);',
    'if (!selected.includes(r)) {',
  ]) {
    assert.ok(view.includes(line), `view.js: ${line}`);
    assert.ok(core.includes(line.replaceAll('camera.', 'eye.')), `core/trail-life.mjs no longer copies: ${line}`);
  }
  for (const [game, mine] of [
    ['if (distance < 155) nearby.push({ r, distance });', 'if (distance < nearM) nearby.push({ r, distance });'],
    ['const speed = distance < 160 ? riderSpeed(r, car, walkers, riders) : r.cruise;', 'const speed = distance < paceM ? riderSpeed(r, car, walkers, riders) : r.cruise;'],
    ['const made = Array.from({ length: low ? 4 : 8 }, (_, i) => createBicycle(i, bodies[i % 2]));', 'pool = Array.from({ length: TRAIL_POOL }, (_, i) => ({ place: i, visible: false }));'],
    ['visible = Math.min(pool.length, nearby.length);', 'const visible = Math.min(pool.length, nearby.length);'],
    ['const selected = nearby.slice(0, visible).map((n) => n.r);', 'const selected = nearby.slice(0, visible).map((n) => n.r);'],
    ['bike = pool.find((b) => !b.group.visible);', 'bike = pool.find((b) => !b.visible);'],
    ['} else y = sections.height(r.station, r.offset);', '} else y = sections.height(r.station, r.offset);'],
    ['bike.group.position.set(r.x, y, r.z);', 'drawn.push([bike.place, r.id, r.x, y, r.z, r.heading, r.phase, r.roll]);'],
    ['if (nearby.length && !loading && clock >= nextLoad) {', 'if (nearby.length && !loading) loading = true;'],
  ]) {
    assert.ok(view.includes(game), `view.js: ${game}`);
    assert.ok(core.includes(mine), `core/trail-life.mjs: ${mine}`);
  }
  assert.ok(core.includes('const TRAIL_NEAR_M = 155, TRAIL_PACE_M = 160;') && core.includes('export const TRAIL_POOL = 8;'));
  assert.ok(view.includes('bike.group.rotation.y = -r.heading;') && view.includes('bike.pose(r.phase, r.roll);'));
  // (makeSections: a section every 2.5 m or less, its height mixed across and along as the core's; the heights it
  // ramps and lifts at a crossing, and since Dec 30 raises over a bank or the photographed lawn under a piece, are the
  // drawn paving's, which the scenery capture reads back into the rows; since Dec 30 main.js makes them once for all)
  const made = read('waterfront/main.js');
  assert.ok(made.includes("import { makeSections } from './marina-trail/sections.mjs';"), 'main.js makes the sections');
  assert.ok(made.includes('const bikeSections = makeSections(bikeTrail, ground, south ? stoneTop(northSegments) : curbTop, harborGrade, groundCover.top);'));
  assert.ok(view.includes('export function createTrailLife(scene, { trail, sections, ground, low, lane = null, laneTop = null }) {'));
  for (const line of [
    'const count = Math.ceil(trail.length / 2.5),',
    'step = trail.length / count;',
    'const index = Math.min(count - 1, Math.max(0, Math.floor(s / step))),',
    't = Math.min(1, Math.max(0, s / step - index));',
  ]) assert.ok(sectionsFile.includes(line) && core.includes(line.startsWith('step =') ? line.replace(/;$/, ',') : line), `sections.mjs and core/trail-life.mjs: ${line}`);
  // (since Dec 30 on the paving's two triangles, as paving.mjs draws a piece)
  const weights = 'const weights = (u, t) => (u + t <= 1 ? [1 - u - t, u, t, 0] : [0, 1 - t, 1 - u, u + t - 1]);';
  assert.ok(sectionsFile.includes(weights) && core.includes(weights));
  assert.ok(sectionsFile.includes('export const TRIANGLES = [[0, 1, 2], [1, 3, 2]];'));
  assert.ok(sectionsFile.includes('[w0, w1, w2, w3] = weights((offset + HALF) / TRAIL_WIDTH, t);') && core.includes('[w0, w1, w2, w3] = weights((offset + half) / width, t);'));
  assert.ok(sectionsFile.includes('return a.inner * w0 + a.outer * w1 + b.inner * w2 + b.outer * w3;') && core.includes('return a[0] * w0 + a[1] * w1 + b[0] * w2 + b[1] * w3;'));
  // (the bike lane's riders, lane.mjs, on the same pool: main.js gives the lane and its kerb top, the view rides them
  // after the trail's riders, the cab one more rider in the lane, and draws them at the road eased up to the kerb)
  const main = read('waterfront/main.js'), driveCore = read('visionos/core/drive-core.mjs');
  assert.ok(main.includes("const trailLife = createTrailLife(scene,{trail:bikeTrail,sections:bikeSections,ground,low,\n    lane:params.get('busy')==='0'?null:makeBikeLane(routeCurbs.segments),laneTop:curbTop});"), 'main.js gives the trail life the bike lane');
  assert.ok(driveCore.includes('{ ground, lane: makeBikeLane(curbs.segments), laneTop: routeStoneTop }'));
  assert.ok(view.includes('laneRiders = lane && !low ? createLaneRiders(lane) : [], onLane = [], cab = {};') && core.includes('const laneRiders = lane && ground ? createLaneRiders(lane) : [], onLane = [], cab = {};'));
  for (const line of [
    'Object.assign(cab, { x: car.x, z: car.z, heading: car.heading, speed: car.speed, reach: 1.7 });',
    'onLane.length = 0;',
    'const ahead = [cab, ...onLane];',
    'stepLaneRider(lane, r, dt, { car: seen ? car : null, seen, safe: seen ? riderSpeed(r, null, walkers, ahead, 0.85) : r.cruise });',
    'const road = ground(r.x, r.z);',
    'y = road + ((r.up > 0.3 ? laneTop?.(r.x, r.z) ?? road : road) - road) * Math.min(1, Math.max(0, (r.up - 0.3) / 0.2));',
  ]) assert.ok(view.includes(line) && core.includes(line), `view.js and core/trail-life.mjs: ${line}`);
  for (const [game, mine] of [
    ['for (const r of laneRiders) if (Math.hypot(r.x - camera.x, r.z - camera.z) < 170) onLane.push(r);', 'for (const r of laneRiders) if (Math.hypot(r.x - eye.x, r.z - eye.z) < LANE_SEEN_M) onLane.push(r);'],
    ['const distance = Math.hypot(r.x - camera.x, r.z - camera.z), seen = distance < 170;', 'const distance = Math.hypot(r.x - eye.x, r.z - eye.z), seen = distance < LANE_SEEN_M;'],
    ['if (distance < 155) nearby.push({ r, distance });\n          stepLaneRider', 'if (distance < nearM) nearby.push({ r, distance });\n          stepLaneRider'],
  ]) assert.ok(view.includes(game) && core.includes(mine), `view.js: ${game}`);
  assert.ok(core.includes('const LANE_SEEN_M = 170;'));
  // (a rider the cab touches, thrown off the bicycle: 'a Marina trail or bike lane cyclist the cab touches ...' below)
  // (the trail's `at`: its side and heading from 1.6 m either way, the core's from the same points)
  for (const line of [
    'a = pathPoint(path, Math.max(0, s - 1.6)),',
    'b = pathPoint(path, Math.min(path.len, s + 1.6));',
    'return { x: p.x - tz * offset, z: p.z + tx * offset, heading: Math.atan2(tx, -tz) };',
  ]) assert.ok(alignment.includes(line) && core.includes(line), `alignment.mjs and core/trail-life.mjs: ${line}`);
  assert.ok(alignment.includes('const clearance = samples.slice(1).map(([x, z], i) => [...samples[i], x, z, TRAIL_WIDTH / 2 + 0.2]);'), 'the trail\'s points read back from its clearance strips');
  // (main.js updates the trail once a frame with the camera and the promenade's people; the drive with the cab)
  assert.ok(read('waterfront/main.js').includes('trailLife.update(dt,car,camera.position,promenade?.state.people ?? []);'));
  assert.ok(read('visionos/core/drive-core.mjs').includes('trailLife?.step(DT, car, { x: car.x, z: car.z }, crowd ? crowd.people : NO_ONE);'));
  // (bikes.js: the bodies by the pool's place, the clip's time by the phase, the helmet on the head as posed now, the parts' turns)
  for (const line of [
    "import teal from '../promenade/runners/models/tee-teal.glb?url';",
    "import orange from '../promenade/runners/models/tee-orange.glb?url';",
    '[teal, orange].map(async (url) => {',
    'const made = Array.from({ length: low ? 4 : 8 }, (_, i) => createBicycle(i, bodies[i % 2]));',
    'mixer.setTime((((phase / (2 * Math.PI)) % 1) + 1) % 1);',
    'bone.localToWorld(headPoint.copy(prototype.head));',
    'helmet.position.copy(headPoint);',
    'for (const w of wheels) w.rotation.x = roll;',
    'arms.rotation.x = phase;',
    'crankY - side * crankRadius * Math.sin(phase),',
    '0.08 + side * crankRadius * Math.cos(phase),',
    'mesh(frames[i % frames.length]).castShadow = true;',
    'const helmet = mesh(helmets[i % 2], group);',
  ]) assert.ok((view + bikes).includes(line), `bikes.js or view.js: ${line}`);
  assert.ok(pose.includes('return (((phase / (2 * Math.PI)) % 1) + 1) % 1;'));
  assert.ok(swift.includes('let share = (phase / (2 * Double.pi)).truncatingRemainder(dividingBy: 1)'));
  assert.ok(pose.includes('pedalZ + side * crankRadius * Math.cos(phase)') && swift.includes('p.pedalZ + side * p.crankRadius * cos(phase)'));
  // (three's mixer: a linear track's keys mixed by their weights, a turn's by slerpFlat)
  const linear = read('node_modules/three/src/math/interpolants/LinearInterpolant.js');
  assert.ok(linear.includes('weight1 = ( t - t0 ) / ( t1 - t0 ),') && linear.includes('weight0 = 1 - weight1;'));
  assert.ok(/values\[ offset0 \+ i \] \* weight0 \+\s+values\[ offset1 \+ i \] \* weight1;/.test(linear));
  const slerp = read('node_modules/three/src/math/interpolants/QuaternionLinearInterpolant.js');
  assert.ok(slerp.includes('Quaternion.slerpFlat( result, 0, values, offset - stride, values, offset, alpha );'));
  assert.ok(slerp.includes('alpha = ( t - t0 ) / ( t1 - t0 );'));
  assert.ok(pose.includes('const w1 = alpha, w0 = 1 - w1') && swift.includes('let w1 = alpha, w0 = 1 - w1'));
});

test('the Marina trail\'s kite fliers still stand, and their kites still swing and show, as view.js createKites has them (core/trail-life.mjs mirrors it)', () => {
  const view = read('waterfront/marina-trail/view.js'), core = read('visionos/core/trail-life.mjs'), drive = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const flatView = squash(view), flatCore = squash(core);
  // (where they stand, who they are, and the kite's swing, place, turn and line: each line the game's and the core's)
  for (const line of [
    'const y = ground(x, z) + 0.05,', 'heading: -0.25,', 'v: 0,', 'visible: true,', "activity: 'watching',", "role: 'kite flier',", 'knockable: true,',
    'const a = t * 0.49 + i * 3;',
    'x + 3 + 1.7 * Math.sin(a),', 'y + 6.4 + 0.65 * Math.sin(a + 0.7),', 'z - 6 - 0.8 * Math.cos(a * 0.7),',
  ]) {
    assert.ok(flatView.includes(squash(line)), `view.js: ${line}`);
    assert.ok(flatCore.includes(squash(line)), `core/trail-life.mjs no longer copies: ${line}`);
  }
  for (const [game, mine] of [
    ['[-3897, -1235],', "spots: Object.freeze([[-3897, -1235], [-4150, -1217]])"],
    ['[-4150, -1217],', "spots: Object.freeze([[-3897, -1235], [-4150, -1217]])"],
    ['id: 906201 + i,', 'id: TRAIL_KITES.firstId + i,'],
    ['kite.visible = line.visible = Math.hypot(camera.x - x, camera.z - z) < 160;', 'k.visible = Math.hypot(eye.x - f.x, eye.z - f.z) < TRAIL_KITES.viewM;'],
    ['kite.rotation.set(-0.27, 0.12, 0.21 * Math.sin(a));', 'const turn = [-0.27, 0.12, 0.21 * Math.sin(a)];'],
    ['pos.setXYZ(0, x + 0.18, y + 1, z - 0.18);', '[x + 0.18, y + 1, z - 0.18],'],
    ['pos.setXYZ(1, (x + kite.position.x) / 2, y + 3.35, z - 3.1);', '[(x + kite[0]) / 2, y + 3.35, z - 3.1],'],
    ['pos.setXYZ(2, kite.position.x, kite.position.y, kite.position.z);', '[kite[0], kite[1], kite[2]],'],
    ['pos = new T.Float32BufferAttribute(new Float32Array(9), 3);', 'export const TRAIL_KITE_POINTS = 3;'],
    ['clock += dt;', 'clock += dt;'],
    ['kites.forEach((k) => k.update(clock, camera));', 'k.pose = trailKitePose(f, i, clock);'],
  ]) {
    assert.ok(flatView.includes(squash(game)), `view.js: ${game}`);
    assert.ok(flatCore.includes(squash(mine)), `core/trail-life.mjs: ${mine}`);
  }
  assert.ok(core.includes("export const TRAIL_KITES = Object.freeze({ spots: Object.freeze([[-3897, -1235], [-4150, -1217]]), firstId: 906201, viewM: 160 });"));
  // (the kites update before the riders, once a frame; the fliers are among main.js's guests, the core's too)
  assert.ok(flatView.indexOf('kites.forEach((k) => k.update(clock, camera));') < flatView.indexOf('for (const r of riders) {'));
  assert.ok(flatCore.indexOf('k.pose = trailKitePose(f, i, clock);') < flatCore.indexOf('for (const r of riders) {'));
  assert.ok(view.includes('fliers = kites.map((k) => k.person);') && view.includes('fliers,'));
  // (a mission's people join them in the game, main.js `missions()?.people?.()`, and the core's: the getaway's stranger)
  assert.ok(read('waterfront/main.js').includes('guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people(),missions()?.people?.() ?? []);'));
  assert.ok(drive.includes('trailLife = createTrailLife(typeof given === \'string\' ? JSON.parse(given) : given, { ground, lane: makeBikeLane(curbs.segments), laneTop: routeStoneTop });'));
  // (main.js hands the trail life its own `ground`: the core's is the road ground the kites' reels stand on too)
  assert.ok(read('waterfront/main.js').includes('const trailLife = createTrailLife(scene,{trail:bikeTrail,sections:bikeSections,ground,low,'));
  assert.ok(drive.includes('const ground = (x, z) => roadGround(world, x, z);'));
});

test("One Maritime Plaza's curtain wall is still the glazing shader maritime-tower.mjs paints into its picture, over the frame the game builds in its tile", () => {
  const glazing = read('waterfront/city-facades/maritime-glazing.js'), plaza = read('waterfront/city-facades/maritime-plaza.js');
  const mine = read('visionos/tools/maritime-tower.mjs');
  // (each number CURTAIN and curtainColour take from the shader)
  for (const line of [
    'vec2 panel = vec2(mpGlass.y / (mpGlass.x > 50.0 ? mpGlass.x/40.0 : mpGlass.x/20.0),',
    'mpGlass.z / 4.38333);',
    'float paneSeed = fract(sin(dot(cell,vec2(18.371,24.675)))*1920.13);',
    'vec3 reflected = mix(vec3(.049,.079,.120),vec3(.028,.052,.092),smoothstep(0.0,1.0,ray.y));',
    'float opaque = smoothstep(.58 - pixel.y*.5, .58 + max(.001,pixel.y)*.5, fraction.y);',
    'vec3 glass = reflected * mix(.92,1.09,paneSeed);',
    'glass = mix(glass, glass*.69 + vec3(.010,.013,.016), opaque);',
    'float vertical = gridLine(panel.x,.016,pixel.x);',
    'float rail = max(gridLine(panel.y,.010,pixel.y),gridLine(panel.y-.58,.008,pixel.y));',
    'return mix(glass, vec3(.092,.101,.105),max(vertical,rail));',
    "if(mpGlass.x > .0) roughnessFactor=.52;')",
    'mpGlass = vec3(curtainWidth, (position.x+.5)*curtainWidth,facadePosition.y-12.2);',
    "'#include <color_fragment>\\nif(mpGlass.x > .0) diffuseColor.rgb = curtainWall();'",
  ]) assert.ok(glazing.includes(line), `maritime-glazing.js: ${line}`);
  assert.ok(read('waterfront/city-facades/street-glass.js').includes('return 1.0 - smoothstep(halfWidth - width * .5, halfWidth + width * .5, distanceToLine);'));
  for (const line of [
    'sill: 12.2, floor: 4.38333, floors: 24,', 'longLights: 40, shortLights: 20, longOver: 50,',
    'spandrel: 0.58, mullion: 0.016, rail: 0.010, spandrelRail: 0.008,',
    'skyLow: [0.049, 0.079, 0.120], skyHigh: [0.028, 0.052, 0.092],',
    'seedLow: 0.92, seedHigh: 1.09, spandrelShade: 0.69, spandrelAdd: [0.010, 0.013, 0.016],',
    'frame: [0.092, 0.101, 0.105], roughness: 0.52,',
    'const paneSeed = fract(Math.sin(cell[0] * 18.371 + cell[1] * 24.675) * 1920.13);',
  ]) assert.ok(mine.includes(line), `maritime-tower.mjs: ${line}`);
  // (the frame's own finish, the sill and the 24 floors to the top brace, and where the game adds it)
  assert.ok(plaza.includes('const material=new THREE.MeshStandardMaterial({roughness:.74,metalness:.12});'));
  assert.ok(mine.includes("name, base: [...base, 1], baseTex: null, metallic: 0.12, roughness: 0.74,"));
  assert.ok(plaza.includes('const sill = 12.2, roof = 124.59, topBrace = 117.4;'));
  assert.ok(read('waterfront/city-facades/index.js').includes('if (id === maritimeTile) group.add(maritimeTower());'));
  assert.ok(read('waterfront/city.js').includes('const facades = createPhotoFacades(root);'));
});

test("the bay's water is still the game's water shader as bay-water.mjs bakes it, its waves still drift with the wind as BayWaves drifts them", async () => {
  const { missingGameLines } = await import('../tools/bay-water.mjs');
  assert.deepEqual(missingGameLines(), [], "the game's water has changed: read it again and run node visionos/tools/bay-water.mjs");
  // (the game's swell offset steps back by the wind each second over its tile, so its pattern goes downwind;
  // the app reads its pictures at uv (x, -z) / tile, so its offset is (-drift.x, +drift.z) t / tile)
  assert.ok(read('waterfront/atmosphere.js').includes('const step = (p, vx, vz, tile) => [mod(p[0] - (vx * ds) / tile, 1), mod(p[1] - (vz * ds) / tile, 1)];'));
  assert.ok(read('waterfront/art/water.js').includes('vec2 s1 = texture2D(tWater, p * (1.0 / 63.0) + uWaterOff.xy).rg * 2.0 - 1.0;'));
  const waves = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/BayWaves.swift');
  assert.ok(waves.includes('let u: Double = -driftMps.x * seconds / tileM'));
  assert.ok(waves.includes('let v: Double = driftMps.y * seconds / tileM'));
  assert.ok(waves.includes('return SIMD2<Float>(localX / t, -localZ / t)'));
  assert.ok(read('visionos/tools/bay-water.mjs').includes("uvs.set([x / tileM, -z / tileM], v * 2);"));
  // (the export lays it, the app draws it in place of the old disc and lights it from the bay's sky, the preview too)
  assert.ok(read('visionos/tools/export-scene.mjs').includes('const bay = await bayPack();'));
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  assert.ok(session.includes('bayWater.update(eye: e, dt: dt, still: model.reduceMotion)'));
  assert.ok(session.includes('for part in bayWater.models { receivers.append(part) }'));
  assert.ok(read('visionos/tools/preview-scene.mjs').includes('uv.setXY(i, (cx + pos.getX(i)) / tile, -(cz + pos.getZ(i)) / tile);'));
  // (the surf: the game's shore foam (missingGameLines holds BAY_FOAM's lines), its own node in the
  // app, outside the waves' drift and light; a cell of its picture a square, the picture's top row north)
  const view = read('visionos/FogCityVision/Sources/BayWaterView.swift');
  assert.ok(view.includes('if let line = entry.surf {'));
  assert.ok(view.includes('if let foam { root.addChild(foam) }'));
  assert.ok(view.includes('models = [levels, farDisc]'), 'the surf is not one of the drifting, lit models');
  assert.ok(read('visionos/tools/bay-water.mjs').includes('const vN = 1 - (row * P + G) / H, vS = 1 - (row * P + P - G) / H;'));
  // (the wakes: BAY_WAVES's loop (missingGameLines holds it), a shape for each kind at each speed in the
  // boat's frame; the kit picks a boat's by its row's speed and lays it at its place, turned to its
  // heading alone; the app carries each boat's under it, only where the boats are drawn)
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/Boats.swift');
  assert.ok(kit.includes('return cells.firstIndex { $0.kind == boat.kind.rawValue && abs($0.speed - boat.speed) <= 1e-6 * max(1, $0.speed) }'));
  assert.ok(kit.includes('let q = simd_quatf(angle: Float(boat.euler.y), axis: SIMD3<Float>(0, 1, 0))'));
  assert.ok(kit.includes('tack: Int(r[b + 9]), speed: r[b + 10]))'));
  assert.ok(view.includes('shown.entity.transform = Transform(matrix: BoatWakes.matrix(for: boat, y: wakeY))'));
  assert.ok(view.includes('for (lane, shown) in wakesDrawn where !seen.contains(lane) { shown.entity.isEnabled = false }'));
  assert.ok(session.includes('bayWater?.updateWakes(boats == nil ? [] : out.boats)'));
  const tool = read('visionos/tools/bay-water.mjs');
  assert.ok(tool.includes('positions.set([u * half, wakes.y, back - shape.length / 2], k * 3);'), "the boat's frame: its middle at the origin, its bow toward -z");
  assert.ok(read('waterfront/bay-water/shader.js').includes('float back = L * 0.5 - ahead;'), "the game's boat place is its middle");
});

test('the cable cars still run, meet the cab, give way to and are given way by the traffic, hold for a race and are drawn as main.js and cable-car/index.js do', () => {
  // (index.js's people, which core/cable-cars.mjs places as its draw does: a car's riders, the waiting
  // lines, the crews pushing a car round on a table and those idle at its edge)
  const RIDERS = [
    'function hash(a, b) {', 'let h = (a * 374761393 + b * 668265263) >>> 0;', 'h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;', 'return (h >>> 8) / 16777216;',
    "const out = [['stand', 0, 0.72, -2.32, 0, 'gripman'], ['stand', 0.38, 0.72, 3.78, -Math.PI / 2, 'conductor']];",
    'for (const z of [-3.55, -2.95, -2.35, -1.75, -1.15]) if (hash(id, k++) < 0.72) out.push([\'sit\', s * 0.98, 1.08, z, s > 0 ? -Math.PI / 2 : Math.PI / 2, \'rider\']);',
    'for (const z of [-3.25, -1.95, -0.85, 3.25]) if (hash(id, k++) < 0.55) out.push([\'stand\', s * 1.43, 0.49, z, s > 0 ? -Math.PI / 2 + 0.5 * s : Math.PI / 2 + 0.5 * s, \'board\']);',
  ];
  const QUEUES = [
    'let left = 0.4, made = 0;', 'for (let i = 1; i < q.length && made < 11; i++) {',
    'const a = q[i - 1], b = q[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);', 'const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;',
    'for (; left < l && made < 11; left += 0.92, made++) {', 'const x = a[0] + ux * left - uz * 0.75, z = a[1] + uz * left + ux * 0.75;',
    'queues.push({ x, z, y: ground(x, z) + 0.38, yaw: -Math.atan2(-ux, uz) });', 'left -= l;',
    "const pt = route.tables.find((t) => t.id === 'powell'), p = poseAt(route, 6);", 'for (let k = 0; k < 9; k++) {',
    'const x = pt.x - p.tz * -7.2 + p.tx * (2 + k * 0.9), z = pt.z + p.tx * -7.2 + p.tz * (2 + k * 0.9);',
    'queues.push({ x, z, y: ground(x, z) + 0.2, yaw: -Math.atan2(-p.tx, p.tz) });',
  ];
  const PUSHERS = [
    'for (const end of [-1, 1]) {', 'const lz = end * 4.55, lx = end * 0.95, h = p.heading;',
    'const wx = p.x + Math.cos(h) * lx - Math.sin(h) * lz, wz = p.z + Math.sin(h) * lx + Math.cos(h) * lz;',
    'const rx = wx - p.x, rz = wz - p.z, tx = -rz, tz = rx, face = Math.atan2(tx, -tz);',
    'const bob = Math.abs(Math.sin(time * 3.2 + end)) * 0.03;',
    "e.set(-0.32, -face, 0, 'YXZ');", 'v3.set(wx, p.y + 0.0 + bob, wz);',
  ];
  const IDLE = [
    "const busy = state.cars.some((c) => c.mode === 'table' && c.table.id === t.id && c.table.phase === 'turn');",
    'for (const k of [0, 1]) {', 'const a = t.mesh.rotation.y + Math.PI / 2 + k * Math.PI + 0.35;',
    'const x = t.x + Math.cos(a) * 5.4, z = t.z + Math.sin(a) * 5.4;',
    'local.makeRotationY(a).setPosition(x, t.y, z);', 'addPerson(\'stand\', local, UNIFORM, SKIN[(k + 3) % SKIN.length], idx);',
  ];
  const index = read('waterfront/cable-car/index.js'), model = read('waterfront/cable-car/model.js');
  const race = read('waterfront/race/index.js'), core = read('visionos/core/drive-core.mjs'), mine = read('visionos/core/cable-cars.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (the game: made on main.js's ground with the Hyde & Beach site; met after the streetcars; its
  // points handed to the traffic with the people crossing, within 260 m of the cab; stepped after
  // the streetcars with the traffic and the cab as circles and the last tick's guests; back round
  // the line on a restart; held by a race as the streetcars are)
  inOrder(main, [
    "import * as turnaroundSite from './hyde-pier/turnaround-site.mjs';",
    'const ground = (x, z) => roadGround(world, x, z);',
    "const cablecars = createCablecars(scene, { roads, ground, site: turnaroundSite, quality: low ? 'low' : 'high',",
    "let transitPeople = keepRiders(transit.people()), guests = trailLife.fliers;",
    // (the Wharf loop's F-line cars, wharf-streetcar/, between the streetcars and the cable cars: core/wharf-streetcars.mjs, its own test below)
    '...parked.nearby(point), ...traffic.nearby(point), ...streetcars.nearby(point), ...wharfCars.nearby(point), ...cablecars.nearby(point),',
    "rails: (held) => { streetcars.setHold?.(held); wharfCars.setHold(held); cablecars.setHold?.(held); },",
    'cablecars.reset();',
    'simTick++;',
    'const movingPeople = crossings ? crossings.crossing.concat(promenade.state.crossing) : [];',
    'if (walking.player && !walking.aboard) movingPeople.push(walking.player);',
    'for (const p of cablecars.yieldPoints()) if (Math.abs(p.x - car.x) < 260 && Math.abs(p.z - car.z) < 260) movingPeople.push(p);',
    'traffic.update(contacts, car, simTick, movingPeople, [], peopleNear, streetViewer);',
    'streetcars.update(contacts, aboard ? null : car, railVehicles, driven);',
    'const cableVehicles = [];',
    'const addVehicle = (st, hl = 2.3, hw = 0.95) => {',
    'const sx = Math.sin(st.heading), cz = -Math.cos(st.heading);',
    'cableVehicles.push({ x: st.x + sx * hl * 0.55, z: st.z + cz * hl * 0.55, r: hw }, { x: st.x - sx * hl * 0.55, z: st.z - cz * hl * 0.55, r: hw });',
    'for (const v of railVehicles) if (v.state && !v.taken && v.active !== false) addVehicle(v.state, v.model?.dimensions?.halfLength, v.model?.dimensions?.halfWidth);',
    'if (!aboard) addVehicle(car, CAR.halfLength, CAR.halfWidth);',
    'cablecars.update({ dt: DT, vehicles: cableVehicles, people: walking.player ? guests.concat(walking.player) : guests,',
    'aspect: (node, edge) => signalAspect(intersections.controls, node, edge, simTick), driven: cableDriven });',
    'guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people(),missions()?.people?.() ?? []);',
    'cablecars.view(camera, dt, onCableNow ?',
  ], 'main.js');
  inOrder(race, ["case 'grid': {", 'body?.rails?.(railHoldFor(course));', "case 'end':", 'body?.rails?.(null);'], 'race/index.js');
  // (index.js's glue, which core/cable-cars.mjs mirrors)
  inOrder(index, [
    'const NEAR_M = 170, PEOPLE_M = 140, VIEW_M = 1400;',
    'export const ROOF_CLEAR = 0.1;',
    'export function makeLift(site) {', 'const [hx, hz] = site.turntable;', 'const d = Math.hypot(x - hx, z - hz);',
    'const w = d < 44 ? 1 : d > 60 ? 0 : 1 - (d - 44) / 16;', 'return 0.245 + 0.205 * w;',
    ...RIDERS,
    'const route = buildCableRoute(roads, ground, site);', 'const headings = tableHeadings(route);',
    'let s = initialCableState(route, { cars: 6 });',
    'const y = ground(t.x, t.z) + lift(t.x, t.z) - 0.012;',
    'mesh.rotation.y = -headings[t.id].depart;',
    ...QUEUES,
    'const p = cablePose(route, c, headings);', 'return { ...p, y: p.y + lift(p.x, p.z) };',
    'if (poseState !== state) { poseList = state.cars.map(poseOf); poseState = state; }',
    'const inbound = c.mode === \'table\' ? (c.table.id === \'hyde\') === (c.table.turn > 0.5) : c.s > route.outbound;',
    'if (c.mode === \'table\') tablesTurn[c.table.id] = p.heading;',
    'if (d > PEOPLE_M) return;',
    'const pushing = c.mode === \'table\' && c.table.phase === \'turn\';',
    "layouts[i].forEach(([kind, x, y, z, yaw, role], k) => {",
    "if (pushing && (role === 'gripman' || role === 'conductor')) return;",
    'local.makeRotationY(yaw).setPosition(x, y, z);', 'm4.multiplyMatrices(carMatrices[i], local);',
    "const uniform = role === 'gripman' || role === 'conductor';",
    'addPerson(kind, m4, uniform ? UNIFORM : CLOTHES[(c.id * 7 + k * 3) % CLOTHES.length], SKIN[(c.id * 5 + k) % SKIN.length], idx);',
    ...PUSHERS,
    'for (const t of tables) if (tablesTurn[t.id] !== undefined) t.mesh.rotation.y = -tablesTurn[t.id];',
    'if (Math.hypot(t.x - observer.x, t.z - observer.z) > PEOPLE_M) continue;',
    ...IDLE,
    'if (Math.hypot(qp.x - observer.x, qp.z - observer.z) > PEOPLE_M) return;',
    'local.makeRotationY(qp.yaw + Math.sin(k * 2.3) * 0.4).setPosition(qp.x, qp.y, qp.z);',
    'addPerson(\'stand\', local, CLOTHES[(k * 3 + 1) % CLOTHES.length], SKIN[(k * 2) % SKIN.length], idx);',
    'nearby(point) {', 'if (Math.abs(p.x - point.x) > 30 || Math.abs(p.z - point.z) > 30) continue;', 'for (const a of [-3.15, -1.05, 1.05, 3.15]) {',
    'if (point.y !== undefined && point.y > ground(x, z) + lift(x, z) + CAR.height + ROOF_CLEAR) continue;', 'out.push({ x, z, r: 1.24, person: false });',
    'yieldPoints() {', 'for (const a of [-4, 0, 4]) out.push({ x: p.x + p.tx * a, z: p.z + p.tz * a, heading: p.heading, v: c.v, cable: true });',
    'setHold(fn) { railHold = typeof fn === \'function\' ? fn : null; },',
    'state = stepCableCars(route, state, { ...input, held: railHold });',
    "if ((lastBell.get(c.id) ?? c.bell) < c.bell) events.push({ kind: 'bell', id: c.id, x: p.x, y: p.y, z: p.z, count: c.bell - lastBell.get(c.id) });",
    "if ((lastClack.get(c.id) ?? c.clack) < c.clack) events.push({ kind: 'clack', id: c.id, x: p.x, y: p.y, z: p.z, v: c.v });",
    'if (events.length > 40) events = events.slice(-40);',
    'for (let i = 0; i < P.count; i += 6) { const d = (P.xs[i] - x) ** 2 + (P.zs[i] - z) ** 2; if (d < best) best = d; }',
    'time += dt;', 'visible = api.trackDistance(o.x, o.z) < VIEW_M;', 'if (visible) draw(lastView, time);',
    'reset() { state = fresh(); lastBell.clear(); lastClack.clear(); events = []; },',
    'draw({ x: 0, z: 0 }, 0);',
  ], 'cable-car/index.js');
  assert.ok(model.includes('export const CAR = Object.freeze({ length: 8.4, width: 2.44, height: 3.2,'), 'model.js CAR');
  // (the core's mirror of it, and its place in the core's tick)
  inOrder(mine, [
    'export function makeLift(site) {', 'const [hx, hz] = site.turntable;', 'const d = Math.hypot(x - hx, z - hz);',
    'const w = d < 44 ? 1 : d > 60 ? 0 : 1 - (d - 44) / 16;', 'return 0.245 + 0.205 * w;',
    ...RIDERS,
    'out.push(CABLE_PEOPLE.kinds.indexOf(kind), x, y, z, yaw, uniform ? CABLE_PEOPLE.uniform : (id * 7 + k * 3) % CABLE_PEOPLE.clothes, (id * 5 + k) % CABLE_PEOPLE.skin, uniform ? 1 : 0);',
    ...QUEUES,
    'queues.forEach((qp, k) => out.push(qp.x, qp.y, qp.z, qp.yaw + Math.sin(k * 2.3) * 0.4, (k * 3 + 1) % CABLE_PEOPLE.clothes, (k * 2) % CABLE_PEOPLE.skin));',
    'const p = cablePose(route, c, headings);', 'return { ...p, y: p.y + lift(p.x, p.z) };',
    'if (Math.abs(p.x - point.x) > 30 || Math.abs(p.z - point.z) > 30) continue;', 'for (const a of [-3.15, -1.05, 1.05, 3.15]) {',
    'if (point.y !== undefined && point.y > ground(x, z) + lift(x, z) + CABLE_CARS.carHeight + CABLE_CARS.roofClear) continue;',
    'for (const a of [-4, 0, 4]) out.push({ x: p.x + p.tx * a, z: p.z + p.tz * a, heading: p.heading, v: c.v, cable: true });',
    'state = stepCableCars(route, state, { dt, vehicles, people, aspect: aspectAt(tick), driven: null, held: railHold });',
    'time += dt;',
    ...PUSHERS.slice(0, -2),
    'out.push(CABLE_PEOPLE.uniform, (c.id + end + 2) % CABLE_PEOPLE.skin, wx, p.y + 0.0 + bob, wz, -face, -0.32, p.x, p.z);',
    "const busy = state.cars.some((c) => c.mode === 'table' && c.table.id === t.id && c.table.phase === 'turn');",
    'const y = t.y + lift(t.x, t.z) - 0.012, rotation = -(tablesTurn[t.id] ?? headings[t.id].depart);',
    ...IDLE.slice(1, -2).map((line) => line.replace('t.mesh.rotation.y', 'rotation')),
    'out.push(CABLE_PEOPLE.uniform, (k + 3) % CABLE_PEOPLE.skin, x, y, z, a, 0, t.x, t.z);',
    'const inbound = c.mode === \'table\' ? (c.table.id === \'hyde\') === (c.table.turn > 0.5) : c.s > route.outbound;',
  ], 'core/cable-cars.mjs');
  inOrder(core, [
    'obstacles.push(...railsNear(car, true));', 'if (cable) obstacles.push(...cable.nearby(car));',
    'traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());',
    'stepRails(contacts);', 'stepCable();',
    'cableGuests = guests();',
    'stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);',
    'for (const v of traffic?.vehicles ?? []) if (v.state && !v.taken && v.active !== false) addVehicle(v.state, v.model?.dimensions?.halfLength, v.model?.dimensions?.halfWidth);',
    'addVehicle(car, CAR.halfLength, CAR.halfWidth);',
    'cable.setHold(race ? railHeld : null);',
    'cable.view(car, DT);',
  ], 'drive-core.mjs');
  assert.deepEqual(missed, [], 'lines of the game or of the app that have moved');
});

test('the sound bank is still one recording sliced by frame, and the captures slice it as the game does', () => {
  const bank = read('waterfront/sound-bank.mjs'), street = read('waterfront/street-audio.js');
  const cabin = read('visionos/tools/capture-cabin-contact.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  inOrder(bank, [
    "import bank from './sound-bank.json' with { type: 'json' };",
    "const res = await fetch(CITY_ASSET_ROOT + 'audio/' + bank.file, { priority: 'low' });",
    'const data = await ctx.decodeAudioData(await res.arrayBuffer());', 'const scale = data.sampleRate / 48000;',
    "if (Math.abs(data.length - bank.frames * scale) > .09 * data.sampleRate) throw Error('Truncated effects');",
    'const pcm = data.getChannelData(0);', 'const from = Math.round(start * scale), count = Math.round(size * scale);',
    'const buffer = ctx.createBuffer(1, count, data.sampleRate);', 'buffer.copyToChannel(pcm.subarray(from, from + count), 0);',
  ], 'sound-bank.mjs');
  // (street audio plays the bank's clips by name; its one-file recordings only when the bank fails)
  inOrder(street, ["const { clips: sounds, ready } = soundBank(ctx);", 'ready.then(ok => {', 'if (ok) return;'], 'street-audio.js');
  // (the cabin's contact clips: the bank sliced in the page as soundBank() slices it)
  inOrder(cabin, [
    'const data = window.__bank, scale = data.sampleRate / 48000;',
    'if (Math.abs(data.length - frames * scale) > .09 * data.sampleRate)',
    'const from = Math.round(start * scale), count = Math.round(size * scale);',
    'decoded.copyToChannel(data.getChannelData(0).subarray(from, from + count), 0);',
  ], 'capture-cabin-contact.mjs');
  assert.deepEqual(missed, [], 'lines of the game or of the tools that have moved');
});

test('the Wharf loop\'s streetcars still run, meet the cab, give way to and are given way by the traffic and hold for a race as main.js and wharf-streetcar/index.js do', () => {
  const index = read('waterfront/wharf-streetcar/index.js'), service = read('waterfront/wharf-streetcar/service.mjs');
  const core = read('visionos/core/drive-core.mjs'), mine = read('visionos/core/wharf-streetcars.mjs'), bridge = read('visionos/core/bridge.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (the game: made on the terrain's ground; met after the streetcars and before the cable cars; held by a
  // race with them; reset between them; its points handed to the traffic after the cable cars'; stepped after
  // the cable cars with the same vehicles and guests)
  inOrder(main, [
    "import { createWharfStreetcars } from './wharf-streetcar/index.js';",
    'const terrainGround = (x, z) => meshGroundHeight(world, x, z);',
    "const wharfCars = createWharfStreetcars(scene, { ground: terrainGround, quality: low ? 'low' : 'high' });",
    '...streetcars.nearby(point), ...wharfCars.nearby(point), ...cablecars.nearby(point),',
    "rails: (held) => { streetcars.setHold?.(held); wharfCars.setHold(held); cablecars.setHold?.(held); },",
    'streetcars.reset();', 'wharfCars.reset();', 'cablecars.reset();',
    'for (const p of cablecars.yieldPoints()) if (Math.abs(p.x - car.x) < 260 && Math.abs(p.z - car.z) < 260) movingPeople.push(p);',
    'for (const p of wharfCars.yieldPoints()) if (Math.abs(p.x - car.x) < 260 && Math.abs(p.z - car.z) < 260) movingPeople.push(p);',
    'cablecars.update({ dt: DT, vehicles: cableVehicles, people: walking.player ? guests.concat(walking.player) : guests,',
    'wharfCars.update({ dt: DT, vehicles: cableVehicles, people: walking.player ? guests.concat(walking.player) : guests });',
  ], 'main.js');
  // (index.js's glue, which core/wharf-streetcars.mjs mirrors)
  inOrder(index, [
    "import OVERHEAD_POLES from './overhead.json' with { type: 'json' };",
    'export const POLES = OVERHEAD_POLES.poles.map(([s, x, z, u, hx, hz]) => ({ s, x, z, u, hx, hz }));',
    'export const RAIL_LIFT = 0.272;',
    'export function boxDistance(x, z) {', 'const [x0, z0, x1, z1] = BOX;', 'return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));',
    'const railTop = (x, z) => ground(x, z) + RAIL_LIFT;', 'let state = initialState(path, CARS), hold = null, viewer = null, frozen = false;',
    "const open = car.mode === 'dwell' ? car.door : 0;",
    'const angle = (side > 0 ? open : 0) * 1.45;',
    'const turn = side > 0 ? (leaf ? Math.PI + angle : -angle) : leaf ? Math.PI - angle : angle;',
    'local.makeRotationY(turn).setPosition(side * (HW - 0.02), 0, leaf ? z1 : z0);',
    'return state.cars.filter((car) => !car.away).map((car) => {', 'const p = carPose(path, car, railTop);',
    "const body = { key: car.id, mass: SPEC.car.mass, x: p.x, z: p.z, vx: p.tx * car.v, vz: p.tz * car.v, box: { heading: p.heading, hl: HALF, hw: HW }, y: p.y, kind: 'streetcar', height: SPEC.car.height };",
    'if (boxDistance(point.x, point.z) > 60) return [];', 'const out = poleCircles(POLES, point);', 'for (const { p, body } of bodies()) {',
    'if (Math.hypot(point.x - p.x, point.z - p.z) > 40) continue;', 'const span = HALF - HW;',
    'for (let i = 0; i < 10; i++) { const o = -span + (2 * span * i) / 9; out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: HW, person: false, body }); }',
    'for (const { p } of bodies()) for (let o = -HALF; o <= HALF + 4; o += 3) out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: 1.4, streetcar: true });',
    "setHold(fn) { hold = typeof fn === 'function' ? fn : null; },",
    'for (const v of vehicles) { const s = v.state ?? v; if (s && Number.isFinite(s.x) && boxDistance(s.x, s.z) < 30) obstacles.push({ x: s.x, z: s.z, r: 1.0 }); }',
    'for (const p of people) if (p && boxDistance(p.x, p.z) < 30) obstacles.push({ x: p.x, z: p.z, r: 0.35 });',
    'if (frozen) return;', 'state = stepService(path, state, { dt, obstacles, held: hold });',
    'reset() { if (!frozen) state = initialState(path, CARS); },',
  ], 'wharf-streetcar/index.js');
  inOrder(service, ["export const HALF = SPEC.car.length / 2, HW = SPEC.car.width / 2;", 'if (car.away) {', 'export function carPose(path, car, railTop) {'], 'wharf-streetcar/service.mjs');
  // (the core's mirror of it, with index.js's numbers in WHARF_CARS)
  inOrder(mine, [
    "import OVERHEAD_POLES from '../../waterfront/wharf-streetcar/overhead.json' with { type: 'json' };",
    'export const WHARF_POLES = OVERHEAD_POLES.poles.map(([s, x, z, u, hx, hz]) => ({ s, x, z, u, hx, hz }));',
    'export const WHARF_RAIL_LIFT = 0.272;',
    'nearM: 60, carM: 40, circles: 10, yieldStep: 3, yieldAhead: 4, yieldR: 1.4, obstacleM: 30, vehicleR: 1.0, personR: 0.35,',
    'yieldM: 260, swing: 1.45, inset: 0.02, wakeM: WAKE_M, hideM: HIDE_M,',
    'const [x0, z0, x1, z1] = BOX;', 'return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));',
    'const railTop = (x, z) => ground(x, z) + WHARF_RAIL_LIFT;', 'let state = initialState(path, CARS), hold = null;',
    'return state.cars.filter((car) => !car.away).map((car) => {', 'const p = carPose(path, car, railTop);',
    "const body = { key: car.id, mass: SPEC.car.mass, x: p.x, z: p.z, vx: p.tx * car.v, vz: p.tz * car.v, box: { heading: p.heading, hl: HALF, hw: HW }, y: p.y, kind: 'streetcar', height: SPEC.car.height };",
    'if (wharfBoxDistance(point.x, point.z) > W.nearM) return [];', 'const out = poleCircles(WHARF_POLES, point);', 'for (const { p, body } of bodies()) {',
    'if (Math.hypot(point.x - p.x, point.z - p.z) > W.carM) continue;', 'const span = HALF - HW;',
    'for (let i = 0; i < W.circles; i++) { const o = -span + (2 * span * i) / (W.circles - 1); out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: HW, person: false, body }); }',
    'for (const { p } of bodies()) for (let o = -HALF; o <= HALF + W.yieldAhead; o += W.yieldStep) out.push({ x: p.x + p.tx * o, z: p.z + p.tz * o, r: W.yieldR, streetcar: true });',
    "setHold(fn) { hold = typeof fn === 'function' ? fn : null; },",
    'for (const v of vehicles) { const s = v.state ?? v; if (s && Number.isFinite(s.x) && wharfBoxDistance(s.x, s.z) < W.obstacleM) obstacles.push({ x: s.x, z: s.z, r: W.vehicleR }); }',
    'for (const p of people) if (p && wharfBoxDistance(p.x, p.z) < W.obstacleM) obstacles.push({ x: p.x, z: p.z, r: W.personR });',
    'state = stepService(path, state, { dt, obstacles, held: hold });',
    'reset() { state = initialState(path, CARS); },',
    "out.push(p.x, p.y, p.z, p.heading, p.pitch, car.mode === 'dwell' ? car.door : 0, car.away ? 1 : 0, car.v);",
  ], 'core/wharf-streetcars.mjs');
  // (the core: made on its terrain's ground; the cab's obstacles and the rivals' after the streetcars and
  // before the cable cars; the points after the cable cars'; reset before them; held with them; stepped after
  // them with their vehicles and people)
  inOrder(core, [
    'const terrainGround = (x, z) => meshGroundHeight(world, x, z);',
    "const wharfCars = harness || options.wharfCars === false ? null : createWharfStreetcars({ ground: terrainGround });",
    'yielding = cable ? cable.yieldPoints().filter((p) => Math.abs(p.x - car.x) < CABLE_CARS.yieldM && Math.abs(p.z - car.z) < CABLE_CARS.yieldM) : NO_ONE;',
    'const wharf = wharfCars.yieldPoints().filter((p) => Math.abs(p.x - car.x) < WHARF_CARS.yieldM && Math.abs(p.z - car.z) < WHARF_CARS.yieldM);',
    'if (wharf.length) yielding = yielding.concat(wharf);',
    '...railsNear(point), ...(wharfCars ? wharfCars.nearby(point) : []), ...(cable ? cable.nearby(point) : []),',
    'wharfCars?.reset();', 'cable?.reset();',
    'railHeld = rails || cable || wharfCars ? railHoldFor(race.course) : null;',
    'obstacles.push(...railsNear(car, true));', 'if (wharfCars) obstacles.push(...wharfCars.nearby(car));', 'if (cable) obstacles.push(...cable.nearby(car));',
    'stepRails(contacts);', 'stepCable();',
    'cable.update({ dt: DT, vehicles, people, tick: tick + 1 });',
    'wharfCars.setHold(race ? railHeld : null);', 'wharfCars.update({ dt: DT, vehicles, people });',
  ], 'drive-core.mjs');
  inOrder(bridge, ['wharfStreetcars: () => JSON.stringify(core.wharfStreetcarInfo()),', 'wharfStreetcarPoses: () => core.wharfStreetcarsPacked(),'], 'bridge.mjs');
  // (and the scenery keeps the loop's rails and overhead, the street's, but not the moving cars)
  assert.ok(read('visionos/tools/capture-scenery.mjs').includes("if (top === 'Wharf F-line streetcars') return /^wharf-streetcar-(rails|overhead)$/.test(names[1] ?? '');"), 'capture-scenery keeps the rails and overhead');
  assert.deepEqual(missed, []);
});

test('the cable cars still sound as cable-car/audio.js does, and the app hears them by its rules', () => {
  const audio = read('waterfront/cable-car/audio.js'), rules = read('waterfront/cable-car/audio-rules.mjs'), main = read('waterfront/main.js');
  const bank = read('waterfront/sound-bank.mjs');
  const core = read('visionos/core/drive-core.mjs'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/CableCars.swift');
  const app = read('visionos/FogCityVision/Sources/CableCarAudio.swift'), session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (the rules the kit's CableCarSounds carries: the earshots, the strikes and the clatter's axles)
  inOrder(rules, [
    'export const EARSHOT = Object.freeze({ hum: 45, bell: 170, clack: 80 });', 'const NEAR = Object.freeze({ hum: 4, bell: 8, clack: 4 });',
    'if (!(metres < far)) return 0;', 'if (metres <= near) return 1;', 'const u = 1 - (metres - near) / (far - near);', 'return u * u;',
  ], 'audio-rules.mjs');
  // (the sound bank's recordings: the bell, a wheel's burst and the hum's loop, captured from them)
  inOrder(audio, [
    "import { playEffect, rollingEffect } from '../sound-bank.mjs';", "const cable = rollingEffect(ctx, bus, 'cable');",
    "if (playEffect(ctx, bus, 'bell', volume * 1.3, 1, at)) return;", "if (playEffect(ctx, bus, 'track', volume, 1, at)) return;",
    'frame({ listener, events = [], track = Infinity, aboard = false, muted = false }) {',
    "const target = muted ? 0 : earshotGain('hum', aboard ? 0 : track) * (aboard ? 1.3 : 1);",
    'hum.gain.setTargetAtTime(cable(target * .13) ? 0 : target * 0.09, ctx.currentTime, 0.25);',
    'const d = Math.hypot(ev.x - listener.x, (ev.y ?? 0) - (listener.y ?? 0), ev.z - listener.z);',
    "const g = earshotGain('bell', ev.player || aboard ? Math.min(d, 6) : d);",
    'for (let k = 0; k < Math.min(4, ev.count ?? 2); k++) strike(k * 0.32, 0.3 * g);',
    "const g = earshotGain('clack', aboard ? Math.min(d, 3) : d);", 'if (g <= 0 || !(ev.v > 0.3)) continue;',
    'const truck = 4.7 / ev.v, axle = 0.84 / ev.v;', 'for (const t of [0, axle, truck, truck + axle]) clack(t, 0.22 * g);',
  ], 'cable-car/audio.js');
  // (the hum's loop eased to its level as the bank's rolling voices are)
  inOrder(bank, ['export function rollingEffect(ctx, bus, id) {', 'src.loop = true;', 'voice.level.gain.setTargetAtTime(gain, t, .045);'], 'sound-bank.mjs');
  inOrder(main, [
    'cableAudio = createCableAudio(audioContext, bus);',
    'cableAudio?.frame({ listener: camera.position, events: cablecars.events(), track: cablecars.trackDistance(camera.position.x, camera.position.z), aboard: onCableNow, muted });',
  ], 'main.js');
  inOrder(core, [
    'function cableCarSounds() {', 'return cable.events().map((e) => ({',
    "type: 'cable', kind: e.kind, id: String(e.id), x: finite(e.x), y: finite(e.y), z: finite(e.z),",
    "...(e.kind === 'bell' ? { count: e.count ?? 2 } : { speed: finite(e.v ?? 0) }),",
  ], 'drive-core.mjs');
  inOrder(kit, [
    'case .hum: return 45', 'case .bell: return 170', 'case .clack: return 80',
    'case .hum: return 4', 'case .bell: return 8', 'case .clack: return 4',
    'guard metres < far else { return 0 }', 'if metres <= close { return 1 }', 'let u = 1 - (metres - close) / (far - close)',
    'let d = (dx * dx + dy * dy + dz * dz).squareRoot()',
    'let strikes = min(play.strikes, max(event.count ?? 2, 0))',
    'guard g > 0, v > play.clackMinV else { return [] }', 'let truck = play.truckM / v', 'let axle = play.axleM / v', 'for delay in [0, axle, truck, truck + axle] {',
    'return target + (current - target) * exp(-dt / 0.045)',
  ], 'CableCars.swift');
  inOrder(loop, ['cableCarsBefore = cableCarsNow; cableCarsNow = core.cableCarPoses()', 'events += core.cableCarSounds()'], 'DriveLoop.swift');
  // (the game's level only: RealityKit adds no fall-off of its own)
  inOrder(app, ['var spatial = SpatialAudioComponent(gain: min(0, gainDb))', 'spatial.distanceAttenuation = .rolloff(factor: 0)', 'emitter.components.set(spatial)', 'humEmitter.components.set(spatial)'], 'CableCarAudio.swift');
  inOrder(session, ['case "cable": cableAudio?.play(event, eye: out.rig.eyeInGame)', 'cableAudio?.update(dt: dt, eye: e)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game or of the app that have moved');
});

test('the dashboard map is still drawn as instruments.js drawMap and street-map.js draw it, and the kit and the app draw it so', () => {
  const instruments = read('waterfront/instruments.js'), streetMap = read('waterfront/street-map.js'), atlas = read('src/ui/map-atlas.ts');
  const page = read('waterfront/index.html'), style = read('waterfront/style.css'), main = read('waterfront/main.js');
  const core = read('visionos/core/drive-core.mjs'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/StreetMap.swift');
  const loop = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveLoop.swift'), card = read('visionos/FogCityVision/Sources/StreetMapCard.swift');
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift'), panels = read('visionos/FogCityVision/Sources/Panels.swift');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (the player's own goal on the city map, `ownGoal`, has no line of the route: the drive has no city map, so always the line)
  inOrder(instruments, [
    'const map = createStreetMap(geography);',
    'let letters = 22, tall = 1, namesMost = 4, lettersAt = -Infinity, keep = [];',
    'if (shown) { letters = 12 * canvas.width / shown; tall = (canvas.height / canvas.clientHeight) / (canvas.width / shown); namesMost = shown > 150 ? 4 : 2; }',
    'function drawMap(car, position, target, street = null, ownGoal = false) {', 'scale = 1.12,', 'heading = car.heading;',
    'ctx.setTransform(1, 0, 0, 1, 0, 0);', "ctx.fillStyle = '#203134';", 'ctx.fillRect(0, 0, w, h);', 'ctx.translate(w * 0.5, h * 0.7);',
    'ctx.scale(scale, scale);', 'ctx.rotate(-heading);', 'map.draw(ctx, car);', 'ctx.beginPath();',
    'const from = ownGoal ? Infinity : Math.max(0, position.s - 260),', 'to = Math.min(route.length, position.s + 290);', 'for (let s = from; s <= to; s += 3) {',
    "ctx.strokeStyle = '#e4ba69';", 'ctx.lineWidth = 4;', 'ctx.stroke();', 'if (target) {', 'ctx.arc(target.x - car.x, target.z - car.z, 6, 0, Math.PI * 2);',
    "ctx.strokeStyle = '#96f3d1';", 'ctx.lineWidth = 3;', 'sizeLetters();',
    'map.names(ctx, car, { w, h, scale, cx: w * 0.5, cy: h * 0.7, tall, keep }, letters, street, namesMost);',
    'ctx.rotate(heading);', 'ctx.moveTo(0, -11);', 'ctx.lineTo(7, 8);', 'ctx.lineTo(0, 5);',
    'ctx.lineTo(-7, 8);', 'ctx.closePath();', "ctx.fillStyle = '#fff2cd';", 'ctx.fill();', 'ctx.lineWidth = 1.4;', "ctx.strokeStyle = '#16272b';",
    'const { here, ahead } = map.streets(car, !target);', 'drawMap(car, pos, target, here, Boolean(goal));',
  ], 'instruments.js');
  inOrder(streetMap, [
    'const SIZE = 768,', 'SCALE = 1.12,', 'RADIUS = SIZE / (2 * SCALE);', 'const START_M = 45,', 'HARD_M = 100,', 'START_TURN = 0.85,', 'SLICE_MS = 2,', 'CHUNK = 120;',
    'yield* paintAtlasSteps(ink, atlas, position, RADIUS, SIZE, 1, heading, CHUNK, false);',
    'function draw(ctx, car) {', 'paint(car, car.heading);', 'ctx.translate(cached.x - car.x, cached.z - car.z);', 'ctx.rotate(cached.heading);',
    'ctx.drawImage(sheets[front].sheet, -RADIUS, -RADIUS, RADIUS * 2, RADIUS * 2);',
    'function names(ctx, car, view, size, skip, most) {', 'ctx.setTransform(1, 0, 0, 1, 0, 0);', 'ctx.font = `700 ${size}px system-ui, sans-serif`;',
    "ctx.strokeStyle = '#0d1a1d';", "ctx.fillStyle = '#fff4d8';",
    'for (const n of shownNames) { ctx.setTransform(1, 0, 0, view.tall ?? 1, n.px, n.py); ctx.strokeText(n.text, 0, 0); ctx.fillText(n.text, 0, 0); }',
  ], 'street-map.js');
  // (the sheet is painted without names since Dec 24: the atlas's names return at once)
  inOrder(atlas, ['if(!names||typeof c.fillText!=="function")return;', 'const font=():void=>{c.font=`600 ${10*pixelRatio}px system-ui`;'], 'map-atlas.ts');
  assert.equal((atlas.slice(0, atlas.indexOf('if(!names||typeof c.fillText!=="function")return;')).match(/c\.font=/g) ?? []).length, 0, 'map-atlas.ts sets a font before the names');
  inOrder(page, ['<canvas id="map" width="384" height="248" aria-label="Street map and route"></canvas>'], 'index.html');
  inOrder(style, ['#navcard {', 'width: 190px;', '#map {', 'width: 100%;', 'height: 118px;'], 'style.css');
  inOrder(main, ['instruments = createInstruments(route, { world, roads, districts, boundary }),', '} else instruments.paint(', 'car,', 'pos,', 'fare,', 'fareTarget(fare),'], 'main.js');
  inOrder(core, [
    'function mapView() {', 'const sheet = streetMap.view({ x: car.x, z: car.z, heading: car.heading });',
    'const way = navigation, s = way.nearest(car.x, car.z).s, line = [];', 'const from = Math.max(0, s - 260), to = Math.min(way.length, s + 290);',
    'for (let at = from; at <= to; at += 3) {', 'const target = shift ? shift.target() : null;',
    'const { here = null } = streetMap.streets({ x: car.x, z: car.z, heading: car.heading }, false) ?? {};',
    'const names = streetMap.names({ x: car.x, z: car.z, heading: car.heading }, here);',
  ], 'drive-core.mjs');
  inOrder(read('visionos/core/street-map.mjs'), [
    'const w = 384, h = 248, shownW = 190, shownH = 118;',
    'return Object.freeze({ w, h, shownW, shownH, scale: 1.12, cx: w * 0.5, cy: h * 0.7, letters: 12 * w / shownW, tall: (h / shownH) / (w / shownW), most: shownW > 150 ? 4 : 2 });',
    'map.names(canvas.getContext(), car, { w: DASH.w, h: DASH.h, scale: DASH.scale, cx: DASH.cx, cy: DASH.cy, tall: DASH.tall, keep: [] }, DASH.letters, street, DASH.most);',
  ], 'core/street-map.mjs');
  inOrder(kit, [
    'public static let dashWidth: CGFloat = 384', 'public static let dashHeight: CGFloat = 248', 'public static let dashShownAspect: CGFloat = 190.0 / 118.0',
    'if let ground = colour("#203134")', 'context.translateBy(x: width * 0.5, y: height * 0.7)', 'context.scaleBy(x: 1.12, y: 1.12)', 'context.rotate(by: -heading)',
    'context.translateBy(x: CGFloat(picture.centre[0] - carX), y: CGFloat(picture.centre[1] - carZ))', 'context.rotate(by: CGFloat(picture.heading))',
    'if let ink = colour("#e4ba69")', 'context.setLineWidth(4)', 'radius: 6, startAngle: 0, endAngle: .pi * 2', 'if let ink = colour("#96f3d1")', 'context.setLineWidth(3)',
    'context.restoreGState()', 'if withNames, let names = view.names, !names.ops.isEmpty {', 'paint(words: names.words, ops: names.ops, into: context, base: .identity)',
    'context.translateBy(x: width * 0.5, y: height * 0.7)', 'context.scaleBy(x: 1.12, y: 1.12)', 'arrow.move(to: CGPoint(x: 0, y: -11))', 'arrow.addLine(to: CGPoint(x: 7, y: 8))', 'arrow.addLine(to: CGPoint(x: 0, y: 5))',
    'arrow.addLine(to: CGPoint(x: -7, y: 8))', 'if let ink = colour("#fff2cd")', 'context.setLineWidth(1.4)', 'if let ink = colour("#16272b")',
  ], 'StreetMap.swift');
  inOrder(loop, ['if ticks > 0 || restarted || map == nil, let view = core.mapView() {', 'if view.sheet.fresh { mapSheet = core.mapSheet(for: view) }'], 'DriveLoop.swift');
  inOrder(card, ['let height = (width / StreetMapPainter.dashShownAspect).rounded()', 'cg.scaleBy(x: size.width / StreetMapPainter.dashWidth, y: size.height / StreetMapPainter.dashHeight)', 'StreetMapPainter.drawDash(view, picture: picture, into: cg)', '.accessibilityLabel("Street map and route")'], 'StreetMapCard.swift');
  inOrder(session, ['if core.streetMap(record: mapText) == 0', 'if let sheet = out.mapSheet { model.streetMap.paint(sheet) }', 'if out.map != nil { model.streetMap.show(out.map) }'], 'DriveSession.swift');
  inOrder(panels, ['if model.streetMapOn {', 'StreetMapCard(state: model.streetMap)'], 'Panels.swift');
  assert.deepEqual(missed, [], 'lines of the game or of the app that have moved');
});

test('the street furniture kit is still met and knocked about as street-furniture-kit/index.js and main.js have it', async () => {
  const { KIT_BLOCK, KIT } = await import('../core/street-kit.mjs');
  const index = read('waterfront/street-furniture-kit/index.js'), mirror = read('visionos/core/street-kit.mjs');
  const core = read('visionos/core/drive-core.mjs'), main = read('waterfront/main.js');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- index.js: the circles of each kind (BLOCK, as core/street-kit.mjs KIT_BLOCK has them), its knock key, its source and its nearby
  const block = Object.entries(KIT_BLOCK).map(([kind, circles]) => `'${kind}': [${circles.map((c) => `[${c.join(', ')}]`).join(', ')}],`);
  inOrder(index, [
    'const BLOCK = {',
    ...block,
  ], 'street-furniture-kit/index.js (BLOCK)');
  inOrder(index, [
    "const knockKey = (p) => 'kit:' + (p.id ?? Math.round(p.x * 10) + ',' + Math.round(p.z * 10)) + ':' + p.kind;",
    'for (const p of placed) if (KNOCKABLE_KINDS.includes(p.kind)) p.knock = knockKey(p);',
    'near(point, reach) {',
    `if (!it.knock || Math.abs(it.x - point.x) > reach + ${KIT.listPad} || Math.abs(it.z - point.z) > reach + ${KIT.listPad}) continue;`,
    'out.push({ key: it.knock, kind: it.kind, x: it.x, z: it.z, y: it.y ?? surfaceY(it, true), yaw: -it.heading });',
    'const pose = knocked ? knockedMatrix(knocked, knockPose) : it.matrix;',
    'nearby(point) {',
    `if (Math.hypot(it.x - point.x, it.z - point.z) > ${KIT.nearM}) continue;`,
    'if (it.knock && knocks?.knocked(it.knock)) continue;',
    'const c = Math.cos(-it.heading), s = Math.sin(-it.heading);',
    'for (const [lx, lz, r] of BLOCK[it.kind] ?? [[0, 0, 0.4]]) {',
    "out.push({ x: it.x + lx * c + lz * s, z: it.z - lx * s + lz * c, r, prop: it.kind, ...(it.knock && knocks ? { knock: it.knock } : {}) });",
  ], 'street-furniture-kit/index.js');
  inOrder(mirror, [
    'if (Math.hypot(it.x - point.x, it.z - point.z) > KIT.nearM) continue;',
    'if (it.knock && knocks?.knocked(it.knock)) continue;',
    'const c = Math.cos(-it.heading), s = Math.sin(-it.heading);',
    'for (const [lx, lz, r] of KIT_BLOCK[it.kind] ?? [[0, 0, 0.4]]) {',
    "out.push({ x: it.x + lx * c + lz * s, z: it.z - lx * s + lz * c, r, prop: it.kind, ...(it.knock && knocks ? { knock: it.knock } : {}) });",
    'if (!it.knock || Math.abs(it.x - point.x) > reach + KIT.listPad || Math.abs(it.z - point.z) > reach + KIT.listPad) continue;',
    'out.push({ key: it.knock, kind: it.kind, x: it.x, z: it.z, y: it.y, yaw: -it.heading });',
    'knocks?.add(source);',
  ], 'core/street-kit.mjs');
  // -- main.js: the knockables' sources in order (the furniture layer's, then the kit's), the kit first of what is near, the cab's less its knockables, the knock step after the body
  inOrder(main, [
    "const furniture = params.get('furniture') === '0' ? null : createStreetFurnitureLayer(scene, { knocks,",
    'const streetFurniture = createStreetFurniture(scene,{knocks,',
    'const things = [...runClub.nearby(point), ...streetFurniture.nearby(point), ...shopLeaves,',
    '...street.nearby(point), ...presidio.nearby(point), ...(arguello?.nearby(point) ?? []), ...southWaterfront.nearby(point),',
    'const obstacles = parkedHere || aboard ? [] : wrecks.clear(deck ? traffic.nearby(car) : knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person), ...beachCarBarrier(car), ...parkedTaxi, ...rampTrucks.obstacles(car)])), car);',
    'car = knocks.step(car, DT, contacts);',
  ], 'main.js');
  inOrder(core, [
    'const knocks = harness ? createKnocks() : createKnocks({',
    'knocks.add({',
    'const kit = harness ? null : context?.kit !== undefined ? (context.kit ? createStreetKit(kitItems(context.kit), { knocks }) : null) : context?.roads ? null : slice.kit ? createStreetKit(kitItems(slice.kit), { knocks }) : null;',
    'const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []), ...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point),',
    'if (knocks.knocked(key) && !flung.has(key)) {', 'knockYaw.set(key, item.knock ? -item.heading : item.yaw ?? 0);',
    'const { at, turn } = knockDrawn(pose, knockYaw.get(key) ?? 0, knockRest.get(key));',
    'let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []), ...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car), ...beach].filter((c) => !c.knock);',
  ], 'drive-core.mjs');
  assert.deepEqual(missed, [], 'lines of the game or the core that have moved');
});

test('the Marina harbour\'s walkways and railing still meet the car as harbor-grade/index.js and main.js have them', async () => {
  const { HARBOR } = await import('../core/harbor.mjs');
  const { HARBOR_MAIN_LINES } = await import('../tools/game-harbor.mjs');
  const index = read('waterfront/harbor-grade/index.js'), grade = read('waterfront/harbor-grade/grade.mjs');
  const core = read('visionos/core/drive-core.mjs'), mirror = read('visionos/core/harbor.mjs'), main = read('waterfront/main.js');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- index.js: the model (the graded world's, measured before the grade), the ground, the surfaces, the railing and its reach, the two wraps
  inOrder(index, [
    'const graded = world.harborGrade ?? null;',
    'const model = graded?.model ?? buildGradeModel({ roads, ground: (x, z) => meshGroundHeight(world, x, z) });',
    'const ground = (x, z) => meshGroundHeight(world, x, z);',
    'const surfaces = harborSurfaces(model, world, ground);',
    'const circles = railingCircles(model), near = circleIndex(circles);',
    `const nearby = (car, r = ${HARBOR.nearM}) => near(car.x, car.z, r);`,
    'contact: surfaces.contact,',
    'return { ...curbView, contact: (x, z) => surfaces.contact(x, z) || curbView.contact(x, z) };',
    'return { ...street, nearby: (car) => street.nearby(car).concat(nearby(car)) };',
  ], 'harbor-grade/index.js');
  // -- grade.mjs: the grade measures its model on the ground before it, and keeps that ground's samples for originalGround
  inOrder(grade, [
    'export function gradeHarborWorld(world, roads, options = {}) {',
    // (meshGroundReader: meshGroundHeight's heights, the tile kept between questions)
    'const original = meshGroundReader(world); // (the heights are written after the last question)',
    'const model = options.model ?? buildGradeModel({ roads, ground: original, ...options });',
    "if (!copies.has(g)) copies.set(g, { ...g, heights: g.heights.slice() });",
    // (since Dec 30 world.ts setHeight, which first gives the field heights of its own where they were shared: the same values)
    'edits.push(value - before); undo.push([g, k, before]); setHeight(g, k, value);',
    'export function originalGround(world) {',
    'const o = g && r.original.get(g);',
  ], 'harbor-grade/grade.mjs');
  inOrder(read('src/sim/world.ts'), ['export function meshGroundReader(world: World): (x: number, z: number) => number {', 'if (!g) return meshGroundHeight(world, x, z);', 'return g.surveyedWater?.(x, z) !== true ? heightOnField(g, x, z) : 0;'], 'world.ts meshGroundReader');
  inOrder(main, HARBOR_MAIN_LINES, 'main.js');
  // (main.js: the roadside's nearby, with the railing, among what is near; the grade before the world's other users)
  inOrder(main, ['const street = harborGrade.wrapRoadside(', 'const things = [...runClub.nearby(point), ...streetFurniture.nearby(point), ...shopLeaves,', '...street.nearby(point), ...presidio.nearby(point),'], 'main.js (near)');
  inOrder(read('waterfront/world.mjs'), ['gradeHarborWorld(world, roads);'], 'world.mjs');
  // -- the core's model and index.js's, over it
  inOrder(mirror, [
    "if (!original.has(g)) original.set(g, { ...g, heights: g.heights.slice() });",
    'const before = Object.create(world, { harborGrade: { value: { original } } });',
    'if (!world.tileGround) return originalGround(before);',
    // (meshGroundReader's own: a tile's lattice where its survey does not say sea, else 0)
    'return g.surveyedWater?.(x, z) !== true ? heightOnField(original.get(g) ?? g, x, z) : 0;',
    'const model = buildGradeModel({ roads, ground: harborGroundBefore(record, world) });',
    'const ground = (x, z) => meshGroundHeight(world, x, z);',
    'const surfaces = harborSurfaces(model, world, ground);',
    'const circles = railingCircles(model), near = circleIndex(circles);',
    'const nearby = (car, r = HARBOR.nearM) => near(car.x, car.z, r);',
  ], 'core/harbor.mjs');
  inOrder(core, [
    'const harbor = harness ? null : context?.harbor !== undefined ? context.harbor : context?.roads ? null : createHarbor(slice.harbor, world, roads);',
    'const kerbContact = harbor ? (x, z) => harbor.contact(x, z) || deckContact(x, z) : deckContact;',
    'return shore === null ? kerbContact(x, z) || (rails ? islandContact(rails, x, z) : 0) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, kerbContact(x, z)) : shore.h;',
    '?? wharfHeight(x, z) ?? (harbor ? harbor.model.deckAt(x, z) : null);',
    'for (const c of cones) if (!knocks.knocked(c.key) && Math.hypot(car.x - c.x, car.z - c.z) < CONES.reachM) out.push({ x: c.x, z: c.z, r: CONES.r, person: false, knock: c.key });',
    'if (harbor) out.push(...harbor.nearby(car));',
    'const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []), ...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point),',
    'for (const c of cones) if (!knocks.knocked(c.key) && Math.hypot(point.x - c.x, point.z - c.z) < CONES.reachM) out.push({ x: c.x, z: c.z, r: CONES.r, person: false, knock: c.key });',
    'if (harbor) out.push(...harbor.nearby(point));',
  ], 'drive-core.mjs');
  assert.deepEqual(missed, [], 'lines of the game or the core that have moved');
});

test('a way\'s nearest point is still projectOnPath\'s loop, which core/quick-nearest.mjs answers from cells', () => {
  const route = read('waterfront/route.mjs'), roads = read('src/sim/roads.ts');
  const core = read('visionos/core/drive-core.mjs'), quick = read('visionos/core/quick-nearest.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the game's: a way's nearest reads every piece, and a later piece wins only when strictly nearer
  inOrder(route, ['export function makeRoute(itinerary) {', 'nearest: (x, z) => projectOnPath(path, x, z),'], 'route.mjs');
  inOrder(roads, [
    'export function projectOnPath(p: Path, x: number, z: number): { s: number; d: number; dist: number } {',
    'let best = { s: 0, d: 0, dist: Infinity };',
    // (since Dec 30 it passes over the pieces that lie, along the way, nearer to the nearest piece so far than its distance
    // less the nearest yet: none of them can be strictly nearer, and a later piece wins only when it is, so the answer is
    // every piece's to the bit, as roads.ts says; the core's cells give that answer)
    'const n = p.xs.length;',
    'for (let i = 0; i + 1 < n; i++) {',
    'const ax = p.xs[i]!;', 'const az = p.zs[i]!;', 'const ex = p.xs[i + 1]! - ax;', 'const ez = p.zs[i + 1]! - az;',
    'const l2 = ex * ex + ez * ez;',
    'let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;',
    't = clamp(t, 0, 1);',
    'const px = ax + ex * t;', 'const pz = az + ez * t;',
    'const dist = Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));',
    'if (dist < best.dist) {',
    'const l = Math.sqrt(l2);',
    'const side = l > 0 ? ((x - px) * -ez + (z - pz) * ex) / l : 0;',
    'best = { s: p.cum[i]! + t * l, d: side, dist };',
    'near = Math.min(near, dist);',
    'const until = p.cum[i]! + dist - near - 1e-4;',
    'while (i + 2 < n && p.cum[i + 2]! <= until) i++;',
    'if (n === 1) {',
  ], 'roads.ts projectOnPath');
  inOrder(read('src/sim/dmath.ts'), ['export function clamp(v: number, lo: number, hi: number): number {', 'return v < lo ? lo : v > hi ? hi : v;'], 'dmath.ts clamp');
  // -- the core's: the same arithmetic, the first of the nearest kept, and where it is used
  inOrder(quick, [
    'let t = l2 > 0 ? ((x - ax) * ex + (z - az) * ez) / l2 : 0;',
    't = t < 0 ? 0 : t > 1 ? 1 : t;',
    'return Math.sqrt((x - px) * (x - px) + (z - pz) * (z - pz));',
    'if (dist < bestDist || (dist === bestDist && i < bestI)) { bestDist = dist; bestI = i; }',
    'const side = l > 0 ? ((x - px) * -ez + (z - pz) * ex) / l : 0;',
    'return { s: cum[i] + t * l, d: side, dist };',
  ], 'core/quick-nearest.mjs');
  inOrder(core, [
    'if (!context?.route) route.nearest = quickNearest(route.path);',
    'if (parkWay) parkWay.nearest = quickNearest(parkWay.path);',
    'function quickLeg(next) {',
    'if (next !== route && next.nearest.held === undefined && !Object.isFrozen(next)) next.nearest = quickNearest(next.path);',
    'changeLeg(next);',
    'crowd: () => crowd, navigation: () => navigation, rules: () => guide.rules, changeLeg: quickLeg,',
  ], 'drive-core.mjs');
  assert.deepEqual(missed, [], 'lines of the game or the core that have moved');
});

test('a fare\'s kerb is still held clear as main.js, fare-kerb.mjs and street-life\'s plan hold it, round the streets city.js streams in', async () => {
  const main = read('waterfront/main.js'), life = read('waterfront/street-life/index.js'), city = read('waterfront/city.js');
  const streamer = read('src/render/tile-streamer.ts'), select = read('src/render/tile-select.ts');
  const core = read('visionos/core/drive-core.mjs'), tiles = read('visionos/core/kerb-tiles.mjs'), session = read('visionos/core/fare-session.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- main.js: which kerb cars a booking sees, which kerbs are settled, the stops held and given back
  inOrder(main, [
    'const standingKerbCars = (box) => city?.streetLife?.standingCars?.(box) ?? [];',
    'const settledKerb = (box, at) => !city?.streetLife?.plannedOver || city.streetLife.plannedOver(box) || boxDistance(box, at.x, at.z) > UNPLANNED_STOP_M;',
    'const dispatch=createCityDispatch(roads,world,parked,{ standing: standingKerbCars, settled: settledKerb })',
    'const fareKerb = createFareClearways();',
    'const next=startFare(route,pos.s,p=>canLoad(p)&&kerbFree(route,p,standingKerbCars,box=>settledKerb(box,car)),null,manual,sequence,undefined,true);',
    'parkTrip = makeMarinaFare({ dispatch, car: origin, viewer: car, sequence: meter.read().rides + 1, canLoad: canPlanLoad });',
    'if (parkTrip) holdStops(parkTrip.route, parkTrip.fare);',
    'function holdStops(path, job) {', 'fareKerb.book(path, job);', 'city.streetLife.clearway?.(fareKerb.zone());',
    'function bookTrip(trip, manual) {', 'changeLeg(trip.route);',
    "fare = { ...trip.fare, allowance: trip.fare.allowance + (manual ? 0 : controlSeconds(rules, trip.fare.pickup, trip.fare.drop)), streetRoute:navigation, tripId:meter.newTrip() };",
    'holdStops(navigation, fare);',
    'simTick++;',
    'if (simTick % 30 === 0 && fareKerb.release(taxiPark?.car ?? car, fareTarget(fare) ? fare : race.active() ? parkTrip?.fare : null)) city.streetLife.clearway?.(fareKerb.zone());',
    'if (open && recoverCab(open, { rescue: true })) return;',
  ], 'main.js');
  inOrder(main, ['const sceneFocus = mode === \'flight\' ? flight.pose : walking.player ?? car;', 'city.update(sceneryViewer, dt, camera, filmScenery ? filmScenery.tick : simTick, walking.player, filmScenery ? filmScenery.seconds : null);'], 'main.js frame');
  // -- street-life/index.js: a tile's plan leaves out the cars in the clearway beyond CLEARWAY_VIEW_M of the eye; plannedOver; standingCars
  inOrder(life, [
    'return [ix * 500, iz * 500, ix * 500 + 500, iz * 500 + 500];',
    'function plan(t, eye = null) {',
    // (since Dec 24 a planned car that overlaps one already planned is left out: the scenery's record is the game's plan)
    't.cars = clearOfOthers(withoutTaken(cars, taken), (c) => carsNear(c.x, c.z, 12));',
    'if (clearBox !== null) {',
    'const all = t.cars.length;',
    't.cars = t.cars.filter((c) => {',
    'if (!inClearway(c, clearZone, clearBox)) return true;',
    'if (!eye || Math.hypot(c.x - eye.x, c.z - eye.z) < CLEARWAY_VIEW_M) { clearwayKeptInView++; return true; }',
    'return false;',
    'clearwayLeftOut += all - t.cars.length;',
    'if (t.planned) { dropCars(t); t.planned = false; }',
    'unload(group) {', 'dropCars(t);',
    'if (best) plan(best, p);',
    'clearway(zone = []) { clearZone = zone.map(({ x, z, r }) => ({ x, z, r })); clearBox = clearwayBox(clearZone); return clearZone.length; },',
    'plannedOver(box) {', 'if (!box) return false;', 'const pad = 3;',
    'for (let i = Math.floor((box[0] - pad) / 500); i <= Math.floor((box[2] + pad) / 500); i++) for (let j = Math.floor((box[1] - pad) / 500); j <= Math.floor((box[3] + pad) / 500); j++)',
    // (a tile streamed in with no buildings plans no cars and counts as planned: the core's tiles are planned as streamed)
    'if (!tiles.get(`t${i}_${j}`)?.planned && !isBare(`t${i}_${j}`)) return false;',
    'standingCars(box) {',
  ], 'street-life/index.js');
  // -- city.js and the streamer: the radius, the hysteresis, the focus's lead, the reselect step
  inOrder(city, [
    'export const TILE_RADIUS_M = 700;', 'const TILE_HYSTERESIS_M = 180;', 'const LEAD_MAX_M = 70;',
    'hysteresis: TILE_HYSTERESIS_M,',
    'streamer.radius = TILE_RADIUS_M;',
    "if (Number.isFinite(position.heading)) { focus.dirX = Math.sin(position.heading); focus.dirZ = -Math.cos(position.heading); }",
    'const back = speed < 0 && Number.isFinite(position.heading) ? -1 : 1;',
    'const lead = Math.min(leadMax, Math.abs(speed) * 2.2) * back;',
    'focus.x = x + focus.dirX * lead + air0.x; focus.z = z + focus.dirZ * lead + air0.z;',
    'life.update(camera);',
  ], 'city.js');
  inOrder(streamer, ['const RESELECT_M = 20;', 'if (this.dirty || !(Math.abs(x - this.lastX) < RESELECT_M && Math.abs(z - this.lastZ) < RESELECT_M)) {',
    'const sel = selectTiles(this.bounds, x, z, present, { radius: this.radius, hysteresis: this.hysteresis });'], 'tile-streamer.ts');
  inOrder(select, ['const keepR = opts.radius + Math.max(0, opts.hysteresis);', 'if (d > keepR) unload.push(b.id);', '} else if (d <= opts.radius) {'], 'tile-select.ts');
  // -- the core's: the same numbers and the same calls, where main.js makes them
  const { KERB_TILES } = await import('../core/kerb-tiles.mjs');
  assert.equal(KERB_TILES.radiusM, 700); assert.equal(KERB_TILES.hysteresisM, 180); assert.equal(KERB_TILES.leadMaxM, 70);
  inOrder(tiles, [
    `tileM: ${KERB_TILES.tileM}, padM: ${KERB_TILES.padM},`,
    `radiusM: ${KERB_TILES.radiusM}, hysteresisM: ${KERB_TILES.hysteresisM}, leadMaxM: ${KERB_TILES.leadMaxM}, leadS: ${KERB_TILES.leadS}, reselectM: ${KERB_TILES.reselectM},`,
    'if (box !== null && inClearway(c, zone, box)) {',
    'if (Math.hypot(c.x - eye.x, c.z - eye.z) < CLEARWAY_VIEW_M) keptInView++;',
    'const lead = Math.min(leadMaxM, Math.abs(speed) * leadS) * (speed < 0 ? -1 : 1);',
    'const x = car.x + Math.sin(car.heading) * lead, z = car.z - Math.cos(car.heading) * lead;',
    'if (Math.abs(x - lastX) < reselectM && Math.abs(z - lastZ) < reselectM) return null;',
    'const sel = selectTiles(bounds, x, z, present, { radius: radiusM, hysteresis: hysteresisM });',
    'for (let i = Math.floor((b[0] - padM) / tileM); i <= Math.floor((b[2] + padM) / tileM); i++) {',
  ], 'core/kerb-tiles.mjs');
  inOrder(core, [
    'const KERB_RELEASE_TICKS = 30;',
    'return !kerbTiles || kerbTiles.plannedOver(box) || boxDistance(box, at.x, at.z) > UNPLANNED_STOP_M;',
    'fareKerb.book(path, job);',
    'const fare = shift?.target() ? shift.fare : race?.active() ? parkTrip?.fare : null;',
    'if (fareKerb.release(car, fare)) holdClearway();',
  ], 'drive-core.mjs');
  inOrder(core, [
    'parked: fleet, standing: standingKerbCars, settled: settledKerb, holdStops,',
    'const parkDispatch = () => (rideDispatch ??= createCityDispatch(roads, world, fleet, { standing: standingKerbCars, settled: settledKerb }));',
    'if (parkTrip) holdStops(parkTrip.route, parkTrip.fare);',
  ], 'drive-core.mjs');
  inOrder(core, ['if (shift) shiftBefore(guided);', 'if ((tick + 1) % KERB_RELEASE_TICKS === 0) releaseStops();', 'tick++;', 'streamKerb();'], 'drive-core.mjs step');
  inOrder(session, [
    'const dispatch = createCityDispatch(courseStreets(host.roads, course, def), world, parked, settled ? { standing, settled } : { standing });',
    'host.changeLeg(trip.route);',
    'fare = { ...trip.fare, allowance: trip.fare.allowance + (manual ? 0 : controlSeconds(host.rules(), trip.fare.pickup, trip.fare.drop)), streetRoute: navigation, tripId: meter.newTrip() };',
    'host.holdStops?.(navigation, fare);',
    'const next = startFare(course, pos.s, (p) => canLoad(p) && kerbFree(course, p, standing, settled ? (box) => settled(box, car) : null), null, manual, sequence, undefined, true);',
  ], 'core/fare-session.mjs');
  assert.ok(read('waterfront/race/index.js').includes("active: () => ACTIVE.includes(state.phase) || state.phase === 'offered',"), 'race/index.js active');
  assert.ok(read('visionos/core/race-session.mjs').includes("active: () => RACE_ACTIVE.includes(state.phase) || state.phase === 'offered',"), 'and the core\'s race');
  assert.deepEqual(missed, [], 'lines of the game or the core that have moved');
});

test('the garage and shop are still the game\'s: progress/index.js\'s marker, hooks and card, garage-view.js\'s words, apply-loadout.js\'s paint', async () => {
  const index = read('waterfront/progress/index.js'), view = read('waterfront/progress/garage-view.js');
  const shopView = read('waterfront/progress/shop-view.js'), storyView = read('waterfront/progress/story-view.js');
  const loadout = read('waterfront/progress/apply-loadout.js'), raceIndex = read('waterfront/race/index.js');
  const core = read('visionos/core/drive-core.mjs'), session = read('visionos/core/progress-session.mjs'), race = read('visionos/core/race-session.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const { GARAGE_MARKER, GARAGE_WORDS, COURSE_NAMES, PAINT_BELT } = await import('../core/progress-session.mjs');
  const m = GARAGE_MARKER;
  // -- the marker (index.js): where, how near, how still, how long; the core's numbers are its
  inOrder(index, [
    `export const GARAGE_MARKER = Object.freeze({ x: ${m.x}, z: ${m.z}, r: ${m.r}, leave: ${m.leave}, still: ${String(m.still).replace(/^0/, '')}, wait: ${String(m.wait).replace(/^0/, '')} });`,
    `const COURSE_NAMES = { north: '${COURSE_NAMES.north}', wharf: '${COURSE_NAMES.wharf.replace("'", "\\'")}', ggp: '${COURSE_NAMES.ggp}', alamo: '${COURSE_NAMES.alamo}', hills: '${COURSE_NAMES.hills}' };`,
    'const { createGarage } = await import(\'./garage-view.js\');',
    `const ring = new T.Mesh(new T.RingGeometry(GARAGE_MARKER.r - .45, GARAGE_MARKER.r, ${m.ring.segments}), new T.MeshBasicMaterial({ color: 0x46c8ff, transparent: true, opacity: .55, depthWrite: false, side: T.DoubleSide }));`,
    'const disc = new T.Mesh(new T.CircleGeometry(GARAGE_MARKER.r - .45, 48), new T.MeshBasicMaterial({ color: 0x46c8ff, transparent: true, opacity: .12, depthWrite: false }));',
    `g.fillText('${m.tag.text}', 128, 40);`, `tag.scale.set(${m.tag.width}, ${m.tag.height}, 1);`, `tag.position.y = ${m.tag.up};`,
    'marker.position.set(GARAGE_MARKER.x, y + .2, GARAGE_MARKER.z);',
    'const dt = Math.min(.1, (now - last) / 1000); last = now;',
    `marker.visible = d < ${m.show};`,
    'if (marker.visible) marker.children[0].material.opacity = .45 + .2 * Math.sin(now / 300);',
    'const busy = Boolean(ctx.race?.active?.());',
    'markerState.near = d < GARAGE_MARKER.r;',
    'if (d > GARAGE_MARKER.leave) markerState.armed = true;',
    'still = markerState.near && Math.hypot(car.speed ?? 0, car.lateral ?? 0) < GARAGE_MARKER.still ? still + dt : 0;',
    'if (still >= GARAGE_MARKER.wait && markerState.armed && !busy && !c.garage?.isOpen?.()) {',
    'markerState.armed = false; markerState.opens++;',
  ], 'progress/index.js marker');
  inOrder(session, [
    'const now = frames * FRAME_MS, dt = Math.min(0.1, (now - lastMs) / 1000);',
    'if (d > GARAGE_MARKER.leave) marker.armed = true;',
    'still = near && Math.hypot(car.speed ?? 0, car.lateral ?? 0) < GARAGE_MARKER.still ? still + dt : 0;',
    'if (still >= GARAGE_MARKER.wait && marker.armed && !busy && !open) {',
    'marker.armed = false; marker.opens++;',
  ], 'core/progress-session.mjs marker');
  // -- the race's hook (index.js) and where the race calls it (race/index.js), and the core's
  inOrder(index, [
    'if (!PLAYER_CARS.includes(v)) return tune; // (upgrades fit the player\'s own car: a won car races as the game already races it)',
    'return upgradedTune(tune, store.get().owned.upgrade, { stock: stock() });',
    'const out = recordRace(d.rivals, race, d.races);',
    'if (!out.counted) return;',
    'd.races = [...d.races, race.id].slice(-32);',
    'for (const e of events) if (e.type === \'won\') store.grant(\'car\', e.car, \'rival\');',
    'if (e.type === \'line\' || e.type === \'lost\' || e.type === \'won\') rows.push([first, \'“\' + e.text + \'”\']);',
    `if (e.type === 'offer') rows.push(['${GARAGE_WORDS.rowRematch}', first + '${GARAGE_WORDS.rowAsks}' + COURSE_NAMES[STORIES[e.rival].home]]);`,
    `if (e.type === 'won') rows.push(['${GARAGE_WORDS.rowGarage}', (itemOf('car', e.car)?.name ?? 'The car') + '${GARAGE_WORDS.rowCarYours}']);`,
    `if (lastRace.stock) rows.push(['${GARAGE_WORDS.rowCar}', '${GARAGE_WORDS.rowStock}']);`,
  ], 'progress/index.js hooks');
  // (the tank's ninth bottle: the tune's cap on the race meter, the HUD's rack of four and a number past it,
  // as the kit's NOSRack splits the meter and the app's NOSMeter draws it)
  inOrder(read('waterfront/progress/upgrades.mjs'), ["'nitro-tank': Object.freeze({ boostCap: BOOST.max + BOOST.pip }),", "if (ids.includes('nitro-tank')) out.boostCap = UPGRADE_EFFECT['nitro-tank'].boostCap;"], 'progress/upgrades.mjs');
  inOrder(read('waterfront/race/race-car.mjs'), ['let boost = tune?.boostCap && rc.boost.cap !== tune.boostCap ? { ...rc.boost, cap: tune.boostCap } : rc.boost;'], 'race/race-car.mjs');
  inOrder(read('waterfront/race/hud-boost.js'), [
    'for (let i = 0; i < BOOST.rack; i++) {',
    'const more = Math.max(0, Math.ceil(units / BOOST.pip - 1e-6) - BOOST.rack), shown = units - more * BOOST.pip;',
    'const fill = Math.max(0, Math.min(1, (shown - i * BOOST.pip) / BOOST.pip));',
    'cells.hidden = !more;', "count.textContent = '+' + more;",
  ], 'race/hud-boost.js');
  inOrder(race, ['boost: { pip: BOOST.pip, pips: (progress()?.bottles?.() ?? BOOST.pips), max: (progress()?.bottles?.() ?? BOOST.pips) * BOOST.pip, rack: BOOST.rack },'], 'core/race-session.mjs rack');
  inOrder(read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveFields.swift'), [
    'let more = Swift.max(0, Int((held - 1e-6).rounded(.up)) - rack), shown = held - Double(more)',
    'let fills = (0..<rack).map { i in Swift.min(1, Swift.max(0, shown - Double(i))) }',
  ], 'DriveFields.swift NOSRack');
  inOrder(session, [
    'return upgradedTune(tune, store.get().owned.upgrade, { stock: false });',
    'const r = recordRace(d.rivals, race, d.races);',
    'for (const e of out) if (e.type === \'won\') store.grant(\'car\', e.car, \'rival\');',
    'if (e.type === \'line\' || e.type === \'lost\' || e.type === \'won\') rows.push([first, \'“\' + e.text + \'”\']);',
    'const bottles = () => (store.get().owned.upgrade.includes(\'nitro-tank\') ? (BOOST.max + BOOST.pip) / BOOST.pip : BOOST.max / BOOST.pip);',
  ], 'core/progress-session.mjs hooks');
  inOrder(raceIndex, [
    'try { progress()?.raceFinished?.({ id: session + \':\' + e.raceId, order: finalOrder, position, how: e.how, course: course.id, rematch: rematch?.rival ?? null }); }',
    'tune = progress()?.raceTune?.(tune) ?? tune;',
  ], 'race/index.js');
  inOrder(race, ['if (base) base = progress()?.raceTune?.(base) ?? base;'], 'core/race-session.mjs tune');
  inOrder(race, [
    'try { progress()?.raceFinished?.({ id: session + \':\' + e.raceId, order: keys, position: place, how: e.how, course: course.id, rematch: null }); }',
    'boost: { pip: BOOST.pip, pips: (progress()?.bottles?.() ?? BOOST.pips), max: (progress()?.bottles?.() ?? BOOST.pips) * BOOST.pip, rack: BOOST.rack },',
  ], 'core/race-session.mjs');
  inOrder(core, [
    'const walletMeter = {',
    'const garage = ownMeter ? createProgressSession({ storage: hintStore, meter: walletMeter }) : null;',
    'garage: garage?.isOpen() ? 1 : 0, garageVersion: garage ? garage.version() : 0,',
  ], 'drive-core.mjs');
  inOrder(core, ['if (driver) raw = driver();', 'if (garage?.isOpen() && !race) raw = {};'], 'drive-core.mjs advance');
  // -- the screen's words (garage-view.js, shop-view.js, story-view.js), each in its file
  const quoted = (text, s) => text.includes(`'${s.replace(/'/g, "\\'")}'`) || text.includes(`"${s}"`) || text.includes('`' + s);
  inOrder(view, ['const TABS = Object.freeze([' + GARAGE_WORDS.tabs.map(([k, v]) => `['${k}', '${v}']`).join(', ') + ']);'], 'garage-view.js TABS');
  inOrder(view, ['const UPGRADE_STAT = { ' + Object.entries(GARAGE_WORDS.upgradeStat).map(([k, v]) => (k.includes('-') ? `'${k}'` : k) + `: '${v}'`).join(', ') + ' };'], 'garage-view.js UPGRADE_STAT');
  inOrder(view, ['const UPGRADE_ICON = { ' + Object.entries(GARAGE_WORDS.upgradeIcon).map(([k, v]) => (k.includes('-') ? `'${k}'` : k) + `: '${v}'`).join(', ') + ' };'], 'garage-view.js UPGRADE_ICON');
  inOrder(view, [`const hint = tab === 'upgrade' ? '${GARAGE_WORDS.hints.upgrade}' : tab === 'horn' ? '${GARAGE_WORDS.hints.horn}' : '${GARAGE_WORDS.hints.paint}';`], 'garage-view.js hint');
  inOrder(view, [`if (!r.ok) { say(r.reason === 'owned' ? '${GARAGE_WORDS.alreadyYours}' : '${GARAGE_WORDS.notThisTime}'); render(); return; }`], 'garage-view.js toast');
  for (const key of ['rivalsHint', 'upgradeRaces', 'play', 'yourTaxi', 'fitted', 'isYours', 'closedDetail', 'owned']) if (!quoted(view, GARAGE_WORDS[key])) missed.push(`garage-view.js: ${key} ${GARAGE_WORDS[key]}`);
  for (const key of ['closedTitle', 'closedWhy', 'takeFares']) if (!quoted(shopView, GARAGE_WORDS[key])) missed.push(`shop-view.js: ${key} ${GARAGE_WORDS[key]}`);
  for (const key of ['rivalWon', 'prizeDim', 'rematchReady', 'rematchNote']) if (!quoted(storyView, GARAGE_WORDS[key])) missed.push(`story-view.js: ${key} ${GARAGE_WORDS[key]}`);
  // -- the paint (apply-loadout.js): the yellow it takes, the belt of a two-tone, the mask's arithmetic,
  // which core/progress-session.mjs paintTexel carries line for line
  inOrder(loadout, [
    `const BELT = ${String(PAINT_BELT).replace(/^0/, '')};`,
    'const STOCK_YELLOW = new T.Color(\'#f2b51d\');',
    'vec3 pgTarget = mix(uPgBody, uPgTop, uPgTwo * smoothstep(uPgBelt - 0.012, uPgBelt + 0.012, vPgY));',
    'float near = 1.0 - smoothstep(0.08, 0.22, distance(normalize(c + 1e-4), normalize(uPgStock)));',
    'float sat = smoothstep(0.08, 0.22, max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)));',
    'float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)) / max(1e-3, dot(uPgStock, vec3(0.2126, 0.7152, 0.0722)));',
    'pgMask = near * sat;',
    'if (uPgOn > 0.5) diffuseColor.rgb = mix(c, pgTarget * lum, pgMask);',
  ], 'apply-loadout.js');
  inOrder(session, [
    'const a = unit([c[0] + 1e-4, c[1] + 1e-4, c[2] + 1e-4]), b = unit(stock);',
    'const near = 1 - smooth(0.08, 0.22, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));',
    'const sat = smooth(0.08, 0.22, Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]));',
    'const lum = luma(c) / Math.max(1e-3, luma(stock));',
    'return [0, 1, 2].map((i) => c[i] + (target[i] * lum - c[i]) * mask);',
  ], 'core/progress-session.mjs paintTexel');
  // -- the horns at the rate the core asks for (horns.mjs's default, as garage-view.js asks), and the
  // bridge's garage calls, each one DriveCore.swift makes
  // (a page's start finishes a purchase left pending, as the core's session does when it is made; the
  // device's record handed over is read afresh, a race's or a shift's start handing over the whole of it)
  inOrder(read('waterfront/progress/index.js'), ["try { core.shop.recover(); } catch (error) { console.warn('[progress] recover', error); }"], 'progress/index.js recover');
  inOrder(read('visionos/core/progress-session.mjs'), ['try { shop.recover(); } catch { /* nothing to finish */ }'], 'core/progress-session.mjs recover');
  inOrder(read('visionos/core/drive-core.mjs'), ['const adoptKept = (kept, whole = false) => {', 'garage?.reload();', "adoptKept(raceOptions.kept, raceOptions.kept !== undefined);", "adoptKept(shiftOptions.kept, shiftOptions.kept !== undefined);"], 'drive-core.mjs adoptKept');
  const { HORN_RATE } = await import('../core/progress-session.mjs');
  inOrder(read('waterfront/progress/horns.mjs'), [`export function hornSamples(id, rate = ${HORN_RATE}) {`], 'horns.mjs');
  inOrder(read('waterfront/street-audio.js'), ['custom = sound?.samples?.length && sound.rate ? { loop: Boolean(sound.loop), buffer: null, sound } : null;', 'if (!held && sounding && sounding.once) { sounding = null; return; }', 'voice.loop = !custom || custom.loop;'], 'street-audio.js horn');
  inOrder(view, ['street.horn(true);', "setTimeout(() => { street.horn(false); const c = chosenOf('horn'); street.setHorn(c === 'stock' ? null : hornSamples(c)); }, 600);", 'if (!pad || performance.now() - openSince < 250) return;', 'if (edge(12) || edge(14)) stepMenuFocus(root, -1);', 'if (edge(13) || edge(15)) stepMenuFocus(root, 1);', 'if (edge(4)) cycleTab(-1);', 'if (edge(5)) cycleTab(1);', 'if (edge(1)) close();'], 'garage-view.js playHorn and pollPad');
  const bridge = read('visionos/core/bridge.mjs'), swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift');
  for (const name of ['garageInfo', 'garageText', 'garageKey', 'garagePress', 'openGarage', 'closeGarage', 'garageLoadout', 'hornSamples']) {
    if (!bridge.includes(`    ${name}: (`)) missed.push(`bridge.mjs: ${name}`);
    if (!swift.includes(`"${name}"`)) missed.push(`DriveCore.swift: ${name}`);
  }
  assert.deepEqual(missed, [], 'lines of the game or the core that have moved');
});

test('the other courses are still raced as race/index.js races a pick from its course list: the ladder, the prizes, the cut-off, the records, the card', async () => {
  const index = read('waterfront/race/index.js'), menu = read('waterfront/race/field-game.js'), sticky = read('waterfront/sticky/index.js');
  const race = read('visionos/core/race-session.mjs'), core = read('visionos/core/drive-core.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const { FIELD_RULES, COURSE_MENU, HUD_WORDS } = await import('../core/race-session.mjs');
  // -- the list (without the opening race), a pick from it, what the line pays (settle.mjs: the opening race's prize once,
  // a ladder course's prize, else Dax's stake and the purse; leaving is free), the banner, the card and the cut-off
  inOrder(index, [
    `export const FIELD_RULES = Object.freeze({ dnf: ${FIELD_RULES.dnf} });`,
    'const listed = courses.filter(c => !c.openingAt);',
    'const records = createRaceRecords(storage);', 'const openingPrize = createOpeningPrize(storage);', 'const daxIntro = createDaxIntro(storage);',
    'const menu = createCourseMenu({ onPick: (id) => pickCourse(id), records });',
    'const levelNow = () => raceLevel(course, daxStake);',
    'function pickCourse(id, staged = false, openingRun = false, forDax = false) {',
    'const r = startNow(state, null, staged, openingRun, seen());',
    "case 'go':", 'if (state.openingRun && !rematch) {', 'const t = daxIntro.intro(openingPays && !openingPrize.paid());', "if (t) { say('Dax', t); state = { ...state, lineAt: state.tick }; }",
    "case 'finish': {",
    'const settled = settleFinish({ event: e, order: finalOrder, openingRun: state.openingRun, openingPays, openingPaid: state.openingRun && openingPrize.paid(true), rematch, moneyId: moneyId(e.raceId), level: levelNow() });',
    'if (settled.stake) Promise.resolve(meter.adjust(settled.stake.id, settled.stake.cents)).catch(() => {});',
    'const award = settled.reward ?? settled.purse;', 'if (settled.reward) openingPrize.pay();',
    'fieldResult.best = records.finished(course.id, { seconds: fieldResult.seconds, place: position });',
    'fieldResult.next = !state.openingRun && levelNow() ? nextUp(listed, course, position) : null;',
    "const photo = e.how === 'forfeit' || lineAt === undefined ? null : photoFinish(fieldCars().map((c) => [c.key, { at: c.at ?? lineAt + Math.max(0, finish - c.best) / v }]));",
    `text: state.openingRun ? (settled.rewardCents ? '${HUD_WORDS.earned}' : e.how !== 'line' ? '${HUD_WORDS.unfinished}' : !openingPays ? '${HUD_WORDS.finished}'`,
    ": ordinal(position) + ' of ' + finalOrder.length + '.' + (purse ? ' Purse +$' + (purse / 100).toFixed(0) + '.' : ''))",
    ": settled.prizeCents !== undefined ? prizeResult(settled.prizeCents)",
    ": resultLine({ won, how: e.how, playerInDaxCar: Boolean(stolen), daxInTaxi: inTaxi })) + (purse ? ' Purse +$' + (purse / 100).toFixed(0) + '.' : '') + (photo ? ' Photo finish: ' + Math.abs(photo.by).toFixed(2) + ' s.' : ''),",
    "case 'end':",
    'const gapS = i === 0 ? null : c.at !== null && lead.at !== null ? c.at - lead.at : Math.max(0, (lead.best - c.best) / v);',
    'if (crossedAt.size && dnfAfter === null) dnfAfter = t + FIELD_RULES.dnf;',
    'const out = !state.openingRun && dnfAfter !== null && t >= dnfAfter;',
    "input.finished = youIn || out ? (daxIn && (!youIn || crossedAt.get('race:dax') < crossedAt.get('player')) ? 'dax' : youIn ? 'player' : (you.best >= daxNow ? 'player' : 'dax')) : null;",
    `course.name + (rematch ? ' · rematch' : state.openingRun ? (!openingPays ? '' : openingPrize.paid() ? ' · 1st pays ' + dollars(purseFor(1)) : '${HUD_WORDS.atFinish}') : levelNow() ? ' · Level ' + levelNow() + ' · 1st pays ' + dollars(prizeFor(1, levelNow())) : '${HUD_WORDS.onDax}')`,
    "const offered = state.phase === 'offered', result = state.phase === 'result' && !state.openingRun && !wasLeft(state);",
    "setText('race-card-title', fieldResult ? ordinal(fieldResult.position) + ' OF ' + fieldResult.order.length",
    "const ladder = !rematch && fieldResult?.prize !== null && fieldResult?.prize !== undefined;",
    ": ladder ? 'Level ' + fieldResult.level + '. ' + prizeResult(fieldResult.prize)",
    `: won ? '${HUD_WORDS.youBeat}' : '${HUD_WORDS.daxBeat}'));`,
    "money: rematch ? [['Race', 'Rematch · no stake']] : ladder ? [['Prize', (fieldResult.prize >= 0 ? '+' : '−') + dollars(fieldResult.prize)]]",
    ": [['Race', (won ? '+' : '−') + '$1,000'], ...story.resultRows(), ...(fieldResult?.purse ? [['Purse', '+$' + (fieldResult.purse / 100).toFixed(0)]] : [])],",
    'balance: signedDollars(cents), time: raceClock(state.raceTicks / HZ), best: bestRows(fieldResult?.best, raceClock),',
    "order: fieldResult ? orderWindow(fieldResult.order.map((key) => ({ key, player: key === 'player' })), { top: 1, around: 1, all: 3 }).map(({ key: k, place }) => { const c = fieldResult.cars.get(k), g = fieldResult.rows.get(k)?.gapS;",
    "return [place + '. ' + c.name, c.out ? 'out' : c.at !== null ? raceClock(c.at) : g !== null && g !== undefined ? '+' + g.toFixed(1) + ' s' : 'not in']; }) : [],",
    'news: progress()?.cardRows?.() ?? [] });',
    "if (next) setText('race-next', 'Next: Level ' + next.level + ' · ' + next.name);",
    'return pickCourse(opening?.id, staged, true);',
  ], 'race/index.js');
  inOrder(read('waterfront/race/state.mjs'), ["const s = to(finish(state, events, 'dax', 'forfeit'), 'result'); // (wasLeft)"], 'race/state.mjs stopRace');
  // (story.resultRows is the Presidio chase's, after the north course alone)
  inOrder(read('waterfront/race/story.js'), ['function resultRows() {', 'if (!lastResult) return [];'], 'race/story.js');
  // (only the sticky opening run reserves the park ride)
  inOrder(sticky, ['act.reserveParkRide(opening.course);'], 'sticky/index.js');
  // -- the course list's words
  inOrder(menu, [
    `export const MENU = Object.freeze({ here: ${COURSE_MENU.here} });`,
    'export function createCourseMenu({ onPick, records = null }) {',
    "const wins = records ? ladderWins(items.map((it) => it.course), records) : null;",
    "const ladder = wins?.won ? `<br><span style=\"color:#ffd23a;font-size:12px;font-weight:400\">Levels won: ${wins.won} of ${wins.of}</span>` : '';",
    `${COURSE_MENU.title}\${keys}\${ladder}`,
    "const c = it.course, len = miles(c.length) + ' mi';",
    "const where = i === 0 && it.dist < MENU.here ? 'Race here' : i === 0 ? 'Go to the start · ' + distanceText(it.dist) + ' away' : distanceText(it.dist) + ' away';",
    "const level = c.level ? `<span style=\"color:#ffd23a;font-size:12px\">Level ${c.level} · 1st pays ${dollars(prizeFor(1, c.level))}</span><br>` : '';",
    'const best = bestLine(records?.get(c.id) ?? null, raceClock, ordinal);',
    "${len}${c.laps > 1 ? ' · ' + c.laps + ' laps' : ''}",
    // (since Dec 30 with a smart trainer connected the long flat races come first, long-races.mjs trainerOrder: the drive has
    // no trainer, and without one the order stays the distances')
    'open(courses, x, z, { trainer = false } = {}) {', 'items = coursesByDistance(courses, x, z); sel = 0;',
    "items = trainerOrder(items, { trainer, order: courses.filter((c) => c.long).map((c) => c.id) });",
  ], 'race/field-game.js createCourseMenu');
  // -- the core's own: the mirrored cut-off and finish, and leaving after Go (free)
  inOrder(race, [
    'const settled = settleFinish({ event: e, order: keys, openingRun: state.openingRun, openingPays, openingPaid: Boolean(state.openingRun) && openingPrize.paid(true), rematch: null, moneyId: moneyId(e.raceId), level });',
    'if (settled.reward) openingPrize.pay();',
    'const best = records.finished(course.id, { seconds, place });',
    'if (crossedAt.size && dnfAfter === null) dnfAfter = t + FIELD_RULES.dnf;',
    'const out = !state.openingRun && dnfAfter !== null && t >= dnfAfter;',
    "input.finished = youIn || out ? (daxIn && (!youIn || crossedAt.get('race:dax') < crossedAt.get('player')) ? 'dax' : youIn ? 'player' : (you.best >= daxNow ? 'player' : 'dax')) : null;",
  ], 'core/race-session.mjs');
  if (/forfeit\.(begin|stage|end|recover)/.test(race) || /forfeit\.(begin|stage|end|recover)/.test(core)) missed.push('the core still keeps a forfeit record: leaving a race is free in the game');
  inOrder(core, ['if (race && !race.openingRun() && race.active()) {', 'race.stop();', 'onEnd: () => { if (navigation !== route) legTo(route); },',
    'if (other) legTo(other.course.route);', 'if (!picked && loopFare) reserveParkRide();'], 'core/drive-core.mjs');
  inOrder(race, ["if (e.type === 'end' && !course.opening) env.onEnd?.();"], 'core/race-session.mjs end');
  // -- the course's streets from its grid to its end (main.js onGrid, onEnd), and each course its own gate
  inOrder(index, [
    'gate: c.id === courses[0].id && kits.size === 0 ? gate : finishGate(c.route, c.closed ? c.start : c.finish, ground) };',
    'onGrid(gridPose, course.north ? north : route);',
    'if (!course.north) onEnd?.();',
  ], 'race/index.js grid and end');
  inOrder(read('waterfront/main.js'), [
    'onEnd() { if (navigation !== northRoute) changeLeg(northRoute); },',
    'onGrid(p, course = northRoute) {', 'if (navigation !== course) changeLeg(course);',
  ], 'main.js onGrid and onEnd');
  inOrder(read('visionos/tools/export-scene.mjs'), ['const G = GATE_VIEW, s = def.closed ? def.start : def.finish;', 'const way = core.ways.find((w) => w.id === record.course);',
    "const gate = exportGate(record, core, art, way.route, `race-gate-${record.course}.fcm`);"], 'export-scene.mjs course gates');
  assert.deepEqual(missed, [], 'lines of the game or the core that have moved');
});

test('the city\'s own places along the drive still hand the car their circles as each nearby and main.js have it', async () => {
  const { PLACE_ORDER } = await import('../core/place-contacts.mjs');
  const { PLACE_HOOKS, PLACES_MAIN_LINES, PLACES_WHARF_LINES } = await import('../tools/game-places.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // (main.js: the places made, and asked in this order after the street furniture kit, before the roadside)
  for (const line of PLACES_MAIN_LINES) if (!main.includes(line)) missed.push(`main.js: ${line.slice(0, 120)}`);
  const wharf = read('waterfront/wharf/index.js');
  for (const line of PLACES_WHARF_LINES) if (!wharf.includes(line)) missed.push(`wharf/index.js: ${line.slice(0, 120)}`);
  assert.deepEqual(PLACE_ORDER, Object.keys(PLACE_HOOKS));
  inOrder(main, ['const things = [...runClub.nearby(point), ...streetFurniture.nearby(point), ...shopLeaves, ...(neighborhoodWalkers?.nearby(point) ?? []).filter(notRobot), ...(westBluff?.nearby(point) ?? []),'], 'main.js');
  // (each place's return line, which tools/game-places.mjs widens by one key, and its nearby as the core mirrors it)
  for (const { file, from, also = [] } of Object.values(PLACE_HOOKS)) for (const line of [...also.map((e) => e.from), from]) inOrder(read(file), [line], file);
  inOrder(read(PLACE_HOOKS.westBluff.file), [
    'const cells=new Map(),key=(x,z)=>Math.floor(x/8)*4096+Math.floor(z/8);',
    'const putObstacle=(x,z,r)=>obstacles.put(x,z,{x,z,r});',
    'function nearby({x,z}){', 'if(x< -7415||x> -6660||z< -1741||z> -1382)return [];', 'const close=shop.nearby({x,z});',
    'for(let i=Math.floor((x-5)/8);i<=Math.floor((x+5)/8);i++)', 'for(let j=Math.floor((z-5)/8);j<=Math.floor((z+5)/8);j++)',
    'for(const obstacle of obstacles.get(i*8,j*8))', 'if(Math.abs(x-obstacle.x)<5&&Math.abs(z-obstacle.z)<5)close.push(obstacle);', 'return close;',
  ], 'west-bluff.js');
  inOrder(read(PLACE_HOOKS.lagoonWalk.file), [
    'const inArea=({x,z})=>x>=-2152&&x<=-1984&&z>=-1515&&z<=-1377;', 'function nearby(point) {', 'if(!inArea(point))return [];',
    'const close=p=>Math.abs(p.x-point.x)<6 && Math.abs(p.z-point.z)<6;', 'return envelope.filter(close).concat(people.filter(close).map(p=>({x:p.x,z:p.z,r:.32,person:true})));',
  ], 'lagoon-walk.js');
  inOrder(read(PLACE_HOOKS.turnaround.file), [
    'const entrance=addParkSign(details,group,ground);', 'function nearby(p){', 'if(p.x< -2449||p.x> -2381||p.z< -1313||p.z> -1244)return entrance.nearby(p);',
    'const out=fixed.filter(o=>Math.abs(p.x-o.x)<7&&Math.abs(p.z-o.z)<7);', 'for(const [a,b,r] of fence){',
    'const dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z-a[1])*dz)/(dx*dx+dz*dz)));',
    'const x=a[0]+t*dx,z=a[1]+t*dz;if(Math.hypot(p.x-x,p.z-z)<4)out.push({x,z,r,person:false});', 'out.push(...entrance.nearby(p));', 'return out;',
  ], 'turnaround.js');
  inOrder(read('waterfront/hyde-pier/park-sign.js'), [
    'const ring = bedRing(s), box = ring.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);',
    'function nearby(p) {', 'if (p.x < box[0] - 5 || p.x > box[2] + 5 || p.z < box[1] - 5 || p.z > box[3] + 5) return [];', 'for (let i = 0; i < 4; i++) {',
    'const a = ring[i], b = ring[(i + 1) % 4], dx = b[0] - a[0], dz = b[1] - a[1];',
    'const t = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz)));',
    'out.push({ x: a[0] + t * dx, z: a[1] + t * dz, r: 0.12, person: false });',
    'const [sx, sz] = bedPoint((s.panel[0] + s.posts[1]) / 2, s.signAcross, s);', 'out.push({ x: sx, z: sz, r: 0.3, person: false });', 'return { panel, ring, nearby };',
  ], 'park-sign.js');
  inOrder(read(PLACE_HOOKS.hydePier.file), [
    'if(near){obstacles.push(...points);barriers.push(...lines)}', 'function nearby(p){', 'if(p.x< -2577||p.z< -1644||p.x> -2371||p.z> -1360)return [];',
    'const out=obstacles.filter(o=>Math.abs(p.x-o.x)<6&&Math.abs(p.z-o.z)<6);', 'for(const {a,b,r} of barriers){',
    'if(p.x<Math.min(a[0],b[0])-5||p.x>Math.max(a[0],b[0])+5||p.z<Math.min(a[2],b[2])-5||p.z>Math.max(a[2],b[2])+5)continue;',
    'const dx=b[0]-a[0],dz=b[2]-a[2],t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.z-a[2])*dz)/(dx*dx+dz*dz)));', 'out.push({x:a[0]+t*dx,z:a[2]+t*dz,r,person:false});',
  ], 'hyde-pier/pier.js');
  inOrder(read(PLACE_HOOKS.bakeryCourt.file), ['function nearby(p){', 'if(p.x < -1892 || p.x > -1852 || p.z < -1474 || p.z > -1449)return [];', 'return fixed.filter(o=>Math.abs(p.x-o.x)<6.5&&Math.abs(p.z-o.z)<6.5);'], 'bakery-court.js');
  inOrder(read(PLACE_HOOKS.wharfWheels.file), ['signPost={x:SIGN.x,z:SIGN.z,r:.54}', '},nearby(point){', 'return Math.abs(point.x-SIGN.x)<7&&Math.abs(point.z-SIGN.z)<7?[signPost]:[];'], 'wharf-wheels.js');
  inOrder(read(PLACE_HOOKS.skyStarBoarding.file), ["import {WHEEL} from './wharf-wheels.js';", 'nearby(p){', 'if(Math.abs(p.x-WHEEL.x)>39||Math.abs(p.z-WHEEL.z)>26)return [];', 'return circles.filter(b=>Math.abs(p.x-b.x)<7&&Math.abs(p.z-b.z)<7);'], 'skystar-boarding.js');
  inOrder(read(PLACE_HOOKS.pier41Plaza.file), ['if(point.x< -1660||point.x> -1580||point.z< -1502||point.z> -1450)return [];', 'return obstacles.filter(p=>Math.abs(point.x-p.x)<7&&Math.abs(point.z-p.z)<7);'], 'pier41/plaza.js');
  inOrder(read(PLACE_HOOKS.littleEmbarcadero.file), ['nearby(p){if(p.x< -1806||p.x> -1682||p.z< -1508||p.z> -1478)return [];', 'return obstacles.filter(o=>Math.abs(o.x-p.x)<7&&Math.abs(o.z-p.z)<7);}};'], 'little-embarcadero.js');
  // (the core's mirror of each, and its place among the car's obstacles and the race's)
  const mine = read('visionos/core/place-contacts.mjs'), core = read('visionos/core/drive-core.mjs');
  inOrder(mine, [
    'const bluffKey = (x, z) => Math.floor(x / 8) * 4096 + Math.floor(z / 8);', 'if (x < -7415 || x > -6660 || z < -1741 || z > -1382) return NONE;',
    'for (let i = Math.floor((x - 5) / 8); i <= Math.floor((x + 5) / 8); i++)', 'for (let j = Math.floor((z - 5) / 8); j <= Math.floor((z + 5) / 8); j++)',
    'if (Math.abs(x - obstacle.x) < 5 && Math.abs(z - obstacle.z) < 5) close.push(obstacle);',
    'const inArea=({x,z})=>x>=-2152&&x<=-1984&&z>=-1515&&z<=-1377;', 'const close=p=>Math.abs(p.x-point.x)<6 && Math.abs(p.z-point.z)<6;',
    'return envelope.filter(close).concat(people.filter(close).map(p=>({x:p.x,z:p.z,r:.32,person:true})));',
    'if (p.x < box[0] - 5 || p.x > box[2] + 5 || p.z < box[1] - 5 || p.z > box[3] + 5) return [];', 'out.push({ x: a[0] + t * dx, z: a[1] + t * dz, r: 0.12, person: false });', 'out.push({ x: sx, z: sz, r: 0.3, person: false });',
    'if (p.x < -2449 || p.x > -2381 || p.z < -1313 || p.z > -1244) return entrance.nearby(p);', 'const out = fixed.filter((o) => Math.abs(p.x - o.x) < 7 && Math.abs(p.z - o.z) < 7);',
    'const x = a[0] + t * dx, z = a[1] + t * dz; if (Math.hypot(p.x - x, p.z - z) < 4) out.push({ x, z, r, person: false });', 'out.push(...entrance.nearby(p));',
    'if (p.x < -2577 || p.z < -1644 || p.x > -2371 || p.z > -1360) return NONE;', 'const out = pierObstacles.filter((o) => Math.abs(p.x - o.x) < 6 && Math.abs(p.z - o.z) < 6);',
    'out.push({ x: a[0] + t * dx, z: a[2] + t * dz, r, person: false });',
    'if (p.x < -1892 || p.x > -1852 || p.z < -1474 || p.z > -1449) return NONE;', 'return courtFixed.filter((o) => Math.abs(p.x - o.x) < 6.5 && Math.abs(p.z - o.z) < 6.5);',
    'const wharfWheels = (point) => (Math.abs(point.x - SIGN.x) < 7 && Math.abs(point.z - SIGN.z) < 7 ? [signPost] : NONE);',
    'if (Math.abs(p.x - WHEEL.x) > 39 || Math.abs(p.z - WHEEL.z) > 26) return NONE;', 'return circles.filter((b) => Math.abs(p.x - b.x) < 7 && Math.abs(p.z - b.z) < 7);',
    'if (point.x < -1660 || point.x > -1580 || point.z < -1502 || point.z > -1450) return NONE;', 'return plaza.filter((p) => Math.abs(point.x - p.x) < 7 && Math.abs(point.z - p.z) < 7);',
    'if (p.x < -1806 || p.x > -1682 || p.z < -1508 || p.z > -1478) return NONE;', 'return little.filter((o) => Math.abs(o.x - p.x) < 7 && Math.abs(o.z - p.z) < 7);',
    'const asks = [westBluff, lagoonWalk, turnaround, hyde, bakeryCourt, wharfWheels, skyStarBoarding, pier41Plaza, littleEmbarcadero];',
  ], 'core/place-contacts.mjs');
  inOrder(core, [
    'let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []), ...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car), ...beach].filter((c) => !c.knock);',
    'stepTransit();', 'places?.step(car, DT);', 'residents = streetWalkers ? streetWalkers.step(car, DT) : NO_ONE;',
  ], 'drive-core.mjs (the car)');
  // (the lagoon walk's walkers and West Bluff's shop: stepped once a tick after the transit's riders, the lagoon's first,
  // and among the crowd's guests between the kite fliers and the side streets' walkers)
  inOrder(main, ['transit.step(car,streetViewer);', 'const lagoonVisitors=lagoonWalk.tick(walking.player ?? car,car,walking.player,DT);',
    // (since Dec 30 West Bluff is built later, startQueue: none until it stands; on the drive it stands from the start)
    'const shopVisitors=westBluff?.tick(walking.player ?? car,car,walking.player,DT) ?? [];', 'const residents=neighborhoodWalkers?.step(walking.player ?? car,car,walking.player,DT) ?? [];',
    'guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people(),missions()?.people?.() ?? []);'], 'main.js (the places\' people)');
  inOrder(core, ['ground, walkway: (x, z) => routeStoneTop(x, z) ?? sides?.stoneTop(x, z) ?? ground(x, z),', 'const guests = () => (crossings ? crossings.people : NO_ONE).concat(transitPeople, trailLife ? trailLife.fliers : NO_ONE, places?.visitors?.() ?? NO_ONE, residents, missionPeople());',
    'for (const w of places?.visitors?.() ?? NO_ONE) {', 'const index = visitorLook(w.id);', 'for (const w of residents) {'], 'drive-core.mjs (the places\' people)');
  inOrder(main, ['const lagoonWalk = addLagoonWalk(scene,(x,z) => curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? ground(x,z));'], 'main.js (the lagoon walkers\' ground)');
  inOrder(main, ['const sidewalk = (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z);'], 'main.js (sidewalk)');
  // (the lagoon walk's walkers, made, placed and stepped word for word)
  const LAGOON = [
    'function linePath(points) {', 'const segments = [];', 'let length = 0;', 'for (let i=1; i<points.length; i++) {', 'const [x,z]=points[i-1], [bx,bz]=points[i];',
    'const dx=bx-x, dz=bz-z, span=Math.hypot(dx,dz);', 'segments.push({ x,z,dx:dx/span,dz:dz/span, start:length, end:length+span });', 'length+=span;',
    'function at(distance,offset=0) {', 'const s=segments.find(item=>distance<=item.end)??segments.at(-1);',
    'return { x:s.x+s.dx*(distance-s.start)-s.dz*offset, z:s.z+s.dz*(distance-s.start)+s.dx*offset,', 'heading:Math.atan2(s.dx,-s.dz) };', 'return {length,at};',
    'const path=linePath(row.line);', 'for(let i=0;i<row.count;i++){', 'const forward=i%2===0, station=(i+.5)*path.length/row.count;',
    'people.push({id:760100+people.length,path,travel:forward ? station : 2*path.length+TURN-station,', "cruise:.86+(i%3)*.15,v:0,type:'walker',tote:i%4===1,knockable:true});",
    'function place(p) {', 'const length=p.path.length,lap=2*(length+TURN),travel=p.travel%lap;', 'let station,offset,yaw;', 'if(travel<=length){', 'station=travel;offset=-LANE;yaw=0;',
    '}else if(travel<length+TURN){', 'yaw=(travel-length)/LANE;station=length+LANE*Math.sin(yaw);offset=-LANE*Math.cos(yaw);', '}else if(travel<=2*length+TURN){',
    'station=2*length+TURN-travel;offset=LANE;yaw=Math.PI;', '}else{', 'yaw=Math.PI+(travel-2*length-TURN)/LANE;station=LANE*Math.sin(yaw);offset=-LANE*Math.cos(yaw);',
    'const at=p.path.at(station,offset);', 'p.x=at.x;p.z=at.z;p.y=height(at.x,at.z);p.heading=at.heading+yaw;', 'for(const p of people)place(p);',
    'const inArea=({x,z})=>x>=-2152&&x<=-1984&&z>=-1515&&z<=-1377;', 'const close=p=>Math.abs(p.x-point.x)<6 && Math.abs(p.z-point.z)<6;',
    'return envelope.filter(close).concat(people.filter(close).map(p=>({x:p.x,z:p.z,r:.32,person:true})));',
    'function tick(view,car,player,dt) {', 'if(Math.abs(view.x+2070)>260 || Math.abs(view.z+1440)>260)return [];', 'for(const p of people){', 'if(p.fall)continue;',
    'const fx=Math.sin(p.heading),fz=-Math.cos(p.heading);', 'const ahead=(other,radius)=>{', 'if(!other || other===p) return false;', 'const dx=other.x-p.x,dz=other.z-p.z;',
    'const along=dx*fx+dz*fz;', 'return along>=-.15 && along<radius+.65 && Math.abs(dx*fz-dz*fx)<radius;',
    'const blocked=ahead(car,1.55)||ahead(player,.57)||people.some(other=>ahead(other,.53));', 'p.v=blocked ? 0 : p.cruise;', 'p.travel+=p.v*dt;', 'place(p);', 'return people;',
  ];
  inOrder(read(PLACE_HOOKS.lagoonWalk.file), ['const LANE = .42;', 'const TURN = Math.PI * LANE;', ...LAGOON], 'lagoon-walk.js (the walkers)');
  inOrder(mine, ['const TURN = Math.PI * LANE;', ...LAGOON], 'core/place-contacts.mjs (the lagoon walkers)');
  // (West Bluff's shop: the game's own visitor and door, its feet on the bluff's decks as west-bluff.js deckAt has them:
  // the wharf, the hut's floor and ramp, the highest of the floor triangles supportTri keeps on its grid)
  const GRID = ['const cells=new Map(),key=(x,z)=>Math.floor(x/8)*4096+Math.floor(z/8);', 'function put(x,z,value){const k=key(x,z);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(value);}',
    'return {put,get:(x,z)=>cells.get(key(x,z))??[]};'];
  const TRIANGLE = ['const [ax,ay,az]=a,bx=b[0]-ax,bz=b[2]-az,cx=c[0]-ax,cz=c[2]-az;', 'const determinant=bx*cz-bz*cx;', 'if(Math.abs(determinant)<.0001)return;', 'const contains=(x,z)=>{',
    'const u=((x-ax)*cz-(z-az)*cx)/determinant,v=(bx*(z-az)-bz*(x-ax))/determinant;', 'if(u>=-.00001&&v>=-.00001&&u+v<=1.00001)return ay+u*(b[1]-ay)+v*(c[1]-ay);',
    'const xs=[ax,b[0],c[0]],zs=[az,b[2],c[2]];', 'for(let i=Math.floor(Math.min(...xs)/8);i<=Math.floor(Math.max(...xs)/8);i++)', 'for(let j=Math.floor(Math.min(...zs)/8);j<=Math.floor(Math.max(...zs)/8);j++)floors.put(i*8,j*8,contains);'];
  const DECK = (floor) => ['function deckAt(x,z){', 'if(x< -7412||x> -6665||z< -1735||z> -1387)return undefined;', 'if(insideWharf(x,z))return wharfFloor(x,z);', 'if(x>=-6797&&x<=-6767&&z>=-1434&&z<=-1411){',
    'const [u,v]=hutLocal(x,z);', `if(u>=.24&&u<=hutLength&&Math.abs(v)<=hutWidth/2)return ${floor};`, 'if(u>=-1.32&&u<.24&&Math.abs(v)<=1.55){',
    'const t=(u+1.32)/1.56,toe=ground(...hutPoint(-1.32,v))+.085;', `return toe+(${floor}-toe)*t;`,
    'let highest=-Infinity;', 'for(const triangle of floors.get(x,z)){', 'const y=triangle(x,z);if(y!==undefined)highest=Math.max(highest,y);', 'return Number.isFinite(highest)?highest:undefined;'];
  inOrder(read(PLACE_HOOKS.westBluff.file), ["import {shopVisitor} from './shop-visitor.js';", 'import {insideWharf,wharf,eastShore,storeShore,driveShore,hutPoint,hutLocal,hutLength,hutWidth} from \'./west-bluff-site.mjs\';',
    ...GRID, 'const deckY=ground(-6781.2,-1440)+.04;', 'const wharfFloor=(x,z)=>deckY-.0025*Math.max(0,Math.min(105,(x+6777)*.475-(z+1445)*.88));',
    'function supportTri(a,b,c,color=pavement) {', 'built.triFacing(a,b,c,color,[0,1,0]);', ...TRIANGLE, 'const hut=warmingHut(ground);',
    'const shop=shopVisitor((x,z)=>deckAt(x,z)??ground(x,z),hut.setDoor);', ...DECK('hut.floor')], 'west-bluff.js (the shop)');
  inOrder(mine, ["import { shopVisitor } from '../../waterfront/marine-drive/shop-visitor.js';", "import { insideWharf, hutLocal, hutPoint, hutLength, hutWidth } from '../../waterfront/marine-drive/west-bluff-site.mjs';",
    ...GRID, 'const hutFloor = P.westBluff.hutFloor, deckY = P.westBluff.deckY;', 'function supportTri(a,b,c) {', ...TRIANGLE, 'for (const [a, b, c] of P.westBluff.floors ?? NONE) supportTri(a, b, c);',
    'const wharfFloor=(x,z)=>deckY-.0025*Math.max(0,Math.min(105,(x+6777)*.475-(z+1445)*.88));', ...DECK('hutFloor'),
    'const shop = shopVisitor(deckY === undefined ? ground : (x,z)=>deckAt(x,z)??ground(x,z), () => {});', 'const close = shop.nearby({ x, z });',
    'lagoonVisitors = tick(car, car, undefined, dt);', 'shopVisitors = shop.step(car, car, undefined, dt);'], 'core/place-contacts.mjs (the shop)');
  inOrder(core, ['const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []), ...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point),'], 'drive-core.mjs (the race)');
  assert.deepEqual(missed, []);
});

test('the buildings\' relief is still the game\'s details of the buildings near its camera: the nearest 36 within 140 m, one material', () => {
  // -- the game: building-character.ts BuildingDetailLayer
  const game = read('src/render/building-character.ts');
  assert.ok(game.includes('export const BUILDING_DETAIL_RADIUS=140;'));
  assert.ok(game.includes('export const BUILDING_DETAIL_COUNT=36;'));
  assert.ok(game.includes('.filter(v=>v.d<BUILDING_DETAIL_RADIUS).sort((a,b)=>a.d-b.d||(a.b.id<b.b.id?-1:a.b.id>b.b.id?1:0)).slice(0,BUILDING_DETAIL_COUNT).map(v=>v.b);'));
  assert.ok(game.includes('private readonly material=new THREE.MeshStandardMaterial({name:"building-character-relief",'));
  // -- the bake: the relief in its chunk's relief node, drawn near the cab within the game's radius
  const tool = read('visionos/tools/capture-scenery.mjs');
  assert.ok(tool.includes("const RELIEF_MATERIAL = 'building-character-relief';"));
  assert.ok(tool.includes('export const RELIEF_NEAR_M = 140;'));
  assert.ok(tool.includes("const s = sink(ck, slot > 0 ? (T ?? P).group ?? 'held' : relief ? 'relief' : null);"));
  // -- the app: shown by SceneryCulling at the relief's reach, every look round the cab
  const kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/SceneData.swift');
  assert.ok(kit.includes('public static let reliefSuffix = ":relief"'));
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  assert.ok(session.includes('reliefNear = SceneryCulling(centres: centres, chunkM: scenery.capture.chunkM, radius: near)'));
  assert.ok(session.includes('showRelief(x: x, z: z)'));
});

test('the Marina run club on the drive is run-club.js\'s: its people, circles, loose things, knocks and jumping jacks, where main.js asks them', () => {
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const game = read('waterfront/marina-trail/run-club.js'), mine = read('visionos/core/run-club.mjs'), core = read('visionos/core/drive-core.mjs');
  // (where the club stands, what a car moves there, its runners' places and outfits, its people and their circles, word for word)
  const SAME = [
    'const bench = [-4263,-1183], truck = [-4278.93,-1183.05];', 'const TRUCK_YAW = -Math.PI/2, TRUCK_BOARD = [2.05,-1.315];', "const BENCH_KEY = 'kit:run-club-bench:bench-promenade';",
    'const loose = {', "truck:{ key:'run-club:truck', kind:'coffee-truck', x:truck[0], z:truck[1], yaw:TRUCK_YAW, lift:.02 },",
    "truckBoard:{ key:'run-club:truck-board', kind:'sandwich-board', x:truck[0]-TRUCK_BOARD[1], z:truck[1]+TRUCK_BOARD[0], yaw:TRUCK_YAW, lift:.02, size:[.62,.92,.43] },",
    "clubBoard:{ key:'run-club:board', kind:'sandwich-board', x:bench[0]+1, z:bench[1]+4.15, yaw:0, lift:.045, size:[.82,.91,.4] },",
    "const positions = [{ x:bench[0], z:bench[1], leading:true, outfit:'tee-teal' }];", 'for (const [count,radius] of [[7,3.25],[9,5.25]]) {', 'for (let i=0;i<count;i++) {',
    'const t = (i/(count-1)-.5)*Math.PI*.94 + (count===7?.018:-.02);', 'positions.push({ x:bench[0]+radius*Math.cos(t), z:bench[1]+radius*Math.sin(t),',
    'outfit:RUNNERS[(positions.length*3+1)%RUNNERS.length].id });',
    "const people=positions.map((p,i)=>({id:761000+i,x:p.x,z:p.z,v:0,type:'walker',knockable:true,", 'y:ground(p.x,p.z)+.05,heading:p.leading?Math.PI/2:-Math.atan2(p.x-bench[0],p.z-bench[1])}));',
    'const benchGone=()=>!!knocks?.pose(BENCH_KEY);', 'const items=Object.fromEntries(Object.entries(loose).map(([name,it])=>[name,{...it,y:ground(it.x,it.z)+it.lift}]));',
    'knocks?.add({near:(p,reach)=>movable.filter(it=>Math.abs(it.x-p.x)<reach+4&&Math.abs(it.z-p.z)<reach+4)});',
    'const contacts=()=>movable.flatMap(it=>{', 'const pose=knocks?.pose(it.key);', 'if(pose&&it!==items.truck)return [];', 'const [qx,qy,qz,qw]=pose?.q??[0,Math.sin(it.yaw/2),0,Math.cos(it.yaw/2)];',
    'const yaw=Math.atan2(2*(qx*qz+qw*qy),1-2*(qx*qx+qy*qy));', 'return footprint(pose?.x??it.x,pose?.z??it.z,yaw,it.size??weightOf(it.kind).size).map(c=>({...c,...(knocks?{knock:it.key}:{})}));',
    'nearby:p=>Math.hypot(p.x-bench[0],p.z-bench[1])<34?[...people.filter(w=>Math.hypot(p.x-w.x,p.z-w.z)<8&&!robot(w.id)).map(w=>({x:w.x,z:w.z,r:.33,person:true})),...contacts(),...social.nearby(p)]:social.nearby(p),',
  ];
  inOrder(game, SAME, 'run-club.js');
  inOrder(mine, SAME, 'core/run-club.mjs');
  // (the actors the core steps: each one's jumping jack baked once per outfit, the leader's standing, its mixer started and paced
  // as here; a run once on their way; drawn while the club is; listed only then, the green's visitors after them)
  inOrder(game, ['return {body, clip:bakeJack(body,gltf.animations,{standing:leader})};', "export const runClip=clips=>clips.find(c=>c.name==='run')??clips[0];",
    'const social=createGreenVisitors(scene,ground,socialSeed);', 'group.visible=Math.hypot(camera.x-bench[0],camera.z-bench[1])<265;', 'if(!group.visible)return;', 'const k=p.outfit+(p.leading?\' leader\':\'\');',
    'anchor.position.set(p.x,ground(p.x,p.z)+.05+(p.leading?.461:0),p.z);', 'const jack=mixer.clipAction(clip).play();mixer.setTime(i*.137);mixer.timeScale=.87+(i%5)*.029;',
    'const run=mixer.clipAction(runClip(models.get(p.outfit).animations));', 'stage:p.leading?.461:0,',
    'if(w.v>.1!==a.run.isRunning()){const go=w.v>.1;a.jack.setEffectiveWeight(go?0:1);if(go)a.run.reset().play();else a.run.stop();}', 'a.mixer.update(dt);',
    'const off=Math.min(1,Math.hypot(w.x-(a.homeX??=w.x),w.z-(a.homeZ??=w.z))/.4);', 'a.anchor.position.set(w.x,ground(w.x,w.z)+.05+(gone?0:a.stage)*(1-off),w.z);a.anchor.rotation.y=-w.heading;',
    'nearby:p=>', 'people:()=>group.visible&&actors.length?people.concat(social.people()):social.people(),'], 'run-club.js (the actors)');
  inOrder(mine, ['const actors = positions.map((p, i) => ({ person: people[i], jack: i * .137, scale: .87 + (i % 5) * .029, run: null, stage: p.leading ? .461 : 0, homeX: null, homeZ: null }));',
    'visible = Math.hypot(view.x - bench[0], view.z - bench[1]) < 265;', 'if (!visible) return;', 'const go = w.v > .1;', 'if (go !== (a.run !== null)) a.run = go ? 0 : null;',
    'a.jack += dt * a.scale;', 'if (a.run !== null) a.run += dt * a.scale;', 'people:()=>visible?people.concat(social.people()):social.people(),',
    "const jack = club?.[p.leading ? 'standing' : 'jack'];", 'const off = Math.min(1, Math.hypot(w.x - (a.homeX ?? w.x), w.z - (a.homeZ ?? w.z)) / .4);', 'const y = ground(w.x, w.z) + .05 + (gone ? 0 : a.stage) * (1 - off);',
    "const run = record.runners[r].clips.findIndex(([name]) => name === 'run');"], 'core/run-club.mjs (the actors)');
  // (main.js: made after the furniture layer's knocks, before the street furniture kit's; first among the things a car meets;
  // its people first among the crowd's others the tumble knocks over; updated in the frame with the camera)
  inOrder(main, ['const knocks = createKnocks(', 'const runClub = createRunClub(scene,ground,marinaSeed,knocks);', 'const streetFurniture = createStreetFurniture(scene,{knocks,',
    'const things = [...runClub.nearby(point), ...streetFurniture.nearby(point),',
    'promenade.state.others = runClub.people().concat(trailLife.cyclists(), parkLifeCode?.parkFolks() ?? [], crowdFolks(), race?.fans?.() ?? []);',
    'runClub.update(dt,camera.position,gunplay?.active?gunplay.taken:undefined);'], 'main.js (the run club)');
  inOrder(core, ["import { createRunClub } from './run-club.mjs';", 'const runClub = harness ? null : context?.runClub !== undefined ? context.runClub : context?.roads ? null : createRunClub(ground, { knocks, social: greenVisitors });',
    'const kit = ', 'const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []),',
    'for (const item of [...light, ...docked, ...(runClub ? runClub.items : []), ...(kit ? kit.items : []), ...sets, ...stallItems, ...(jefferson ? jefferson.stands : [])]) {',
    'let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []),',
    'crowd.others = (runClub ? runClub.people() : NO_ONE).concat(trailLife ? trailLife.cyclists() : NO_ONE, parkLife?.folks() ?? NO_ONE, ...placeCrowds.map((c) => c.folks()));', 'runClub?.step(car, DT);'], 'drive-core.mjs (the run club)');
  // (the things the scene draws, tools/game-run-club.mjs and export-scene.mjs exportRunClub: the truck's file and its board
  // lifted out and centred on its base, the board and the truck as pieces about their bases, the towel hidden with the bench)
  inOrder(game, ["createGltfLoader().loadAsync(CITY_ASSET_ROOT+'models/props/coffee-truck.glb').then(({scene:van})=>{", "const sign=van.getObjectByName('chalkboard_sign');",
    'sign.removeFromParent();sign.position.set(-TRUCK_BOARD[0],0,-TRUCK_BOARD[1]);', 'pieces.add(items.truckBoard.key,[sign],items.truckBoard);', 'pieces.add(items.truck.key,[van],items.truck);',
    "mesh.name='run club towel and bottles';", 'pieces.add(items.clubBoard.key,[boardMesh,board],items.clubBoard);',
    "const movable=Object.values(items), pieces=createPieceView(group,'Marina Run Club loose things');",
    "const gone=benchGone();(towel??=group.getObjectByName('run club towel and bottles')).visible=!gone;"], 'run-club.js (its things)');
  const tools = read('visionos/tools/game-run-club.mjs');
  assert.ok(tools.includes("export const RUN_CLUB_TRUCK = Object.freeze({ file: 'public/models/props/coffee-truck.glb', board: 'chalkboard_sign' });"));
  assert.ok(read('waterfront/knockables/piece-view.js').includes('else matrix.compose(new T.Vector3(it.home.x, it.home.y, it.home.z), turn.setFromAxisAngle(up, it.home.yaw), one);'));
  // (the jumping jacks the near bodies' clips file carries: the game's own bakeJack, once per outfit the club wears)
  const near = read('visionos/tools/game-near-bodies.mjs');
  assert.ok(near.includes("import { bakeJack } from '../../waterfront/marina-trail/jumping-jack.mjs';"));
  assert.ok(near.includes("const baked = bakeJack(body, kind.gltf.animations, { standing: which === 'standing' });"));
});

test('Marina Green\'s visitors on the drive are green-visitors.js\'s: their visits, moments, circles and clips, and green-poses.js\'s pose laid over the headset\'s bodies', () => {
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const game = read('waterfront/marina-trail/green-visitors.js'), poses = read('waterfront/marina-trail/green-poses.js'), club = read('waterfront/marina-trail/run-club.js');
  const mine = read('visionos/core/green-visitors.mjs'), mineClub = read('visionos/core/run-club.mjs'), core = read('visionos/core/drive-core.mjs');
  const js = read('visionos/tools/near-pose.mjs'), swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/GreenPose.swift');
  const poser = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearBodies.swift'), driveCore = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift');
  // (the module's own lines, word for word: where the green is, who comes, the visit's clock, a knocked visitor's wait, the
  // moment, the ground, the partner's head, the circles; the kiss's distance from the two heads and their reaches)
  const SAME = [
    'const CENTRE=[-4230,-1197], ENTER=118, LEAVE=150;', 'const PERSON_ID=761200;',
    "const social=CROWD_FILES.map(file=>({id:file.split('/').at(-1).replace('.glb','')", 'sites=greenVisit(session,visit,social.map(m=>m.id),sport.map(m=>m.id));',
    "// What the player's car does to them is promenade/tumble.mjs: a fall, or a step aside.",
    "const person={id:PERSON_ID+site.actors[role].id,x:0,z:0,heading:0,v:0,type:'walker',knockable:true};",
    'const offset=(role===0?-1:1)*.17;', 'return headHeight+ground(site.x+site.ax*offset,site.z+site.az*offset);',
    'if(reaches.every(reach=>Number.isFinite(reach)&&reach>0))site.kissDistance=reaches[0]+reaches[1];',
    '(activity!==\'kiss\'||site.kissDistance!=null)&&pair.every(m=>',
  ];
  assert.ok(game.includes("import {greenVisit,greenMoment} from './green-social.mjs';") && mine.includes("import { greenVisit, greenMoment } from '../../waterfront/marina-trail/green-social.mjs';"));
  inOrder(game, [...SAME, 'const distance=Math.hypot(camera.x-CENTRE[0],camera.z-CENTRE[1]);'], 'green-visitors.js');
  inOrder(mine, [...SAME, 'const distance=Math.hypot(view.x-CENTRE[0],view.z-CENTRE[1]);'], 'core/green-visitors.mjs');
  const STEP = [
    'if(started&&distance>LEAVE)end();', 'if(!started&&distance<ENTER)start();', 'time+=Math.max(0,dt);', 'const {site,pair,supports}=group;',
    'if(pair.some(m=>m.person.fall))group.lost+=Math.max(0,dt);', 'const state=greenMoment(site,time-group.lost,member.role,supports),p=member.person;',
    "if(p.fall){state.x=p.x;state.z=p.z;state.heading=p.heading;state.speed=p.v;state.activity=p.v>.1?'walk':'idle';state.intensity=0;member.stride+=p.v*dt/.83;state.phase=member.stride%1;}",
    'else{p.x=state.x;p.z=state.z;p.heading=state.heading;p.v=0;}', 'const y=ground(state.x,state.z)+.045;',
    'if(!started||Math.hypot(p.x-CENTRE[0],p.z-CENTRE[1])>64)return [];', 'hit.push({x:m.state.x,z:m.state.z,r:.29,person:true});',
    'for(const f of [.25,.75])hit.push({x:feet.x+(hx-feet.x)*f,z:feet.z+(hz-feet.z)*f,r:.28,person:true});',
  ];
  inOrder(game, STEP, 'green-visitors.js (update, nearby)');
  inOrder(mine, STEP, 'core/green-visitors.mjs (step, nearby)');
  assert.ok(game.includes('const partnerHeightDelta=other?other.anchor.position.y+other.headHeight-anchor.position.y-member.headHeight:0;'));
  assert.ok(mine.includes('const partnerHeightDelta=other?other.y+other.headHeight-member.y-member.headHeight:0;'));
  assert.ok(game.includes('if(m.performed===\'pushup\'&&m.bones.Head&&m.bones.L_Foot){') && mine.includes("if(m.performed==='pushup'&&m.outfit.idle){"));
  // (the mixer the core stands in for: the gait, the contact's rest pose and the weights and pace, as green-poses.js sets them)
  const MIXER = ["const gait=activity==='walk'?clamp(speed/1.05,0,1):0;", "const contact=activity==='kiss'&&hasMouth?clamp(intensity,0,1):0;"];
  inOrder(poses, [...MIXER, 'idle?.setEffectiveWeight(1-gait-contact);walk?.setEffectiveWeight(gait);', 'if(walk)walk.timeScale=clamp(speed/1.2,.45,1.5);', 'mixer.update(Math.max(0,dt));',
    "previousCustom=activity!=='walk'&&activity!=='idle'&&intensity>0;"], 'green-poses.js (the mixer)');
  inOrder(mine, ["const gait=activity==='walk'?clamp(speed/1.05,0,1):0;", "const contact=activity==='kiss'&&outfit.mouth?clamp(intensity,0,1):0;", 'const walkScale = clamp(speed/1.2,.45,1.5), step = Math.max(0, dt);',
    'if (1 - gait - contact > 0) member.plays.push(outfit.clips.idle[0], member.idle, 1 - gait - contact);', 'if (gait > 0) member.plays.push(outfit.clips.walk[0], member.walk, gait);',
    'if (contact > 0) member.plays.push(outfit.clips.idle[0], 0, contact);'], 'core/green-visitors.mjs (perform)');
  assert.ok(poses.includes("contactIdle=mixer.clipAction(new T.AnimationClip('kiss-rest',clip.duration,clip.tracks)).play();") && poses.includes('contactIdle.paused=true;'));
  assert.ok(poses.includes('const headHeight=bones.has(\'Head\')?point(\'Head\',scratch).y:1.55;') && poses.includes('if(weight<.29)continue;'));
  // (run-club.js makes the visitors and updates them first; the drive core hands its own to the club, with the near bodies' record)
  inOrder(club, ['const social=createGreenVisitors(scene,ground,socialSeed);', 'social.update(dt,camera,taken);'], 'run-club.js');
  inOrder(mineClub, ['const social = visitors ?? { step() {}, nearby: () => [], people: () => [] };', 'social.step(view, dt);'], 'core/run-club.mjs');
  inOrder(core, ["import { createGreenVisitors } from './green-visitors.mjs';", 'createGreenVisitors(ground, { seed: options.marinaSeed ?? 1, outfits: () => nearRecord?.green ?? null });',
    'createRunClub(ground, { knocks, social: greenVisitors });'], 'drive-core.mjs');
  // (the pose, in the game, in JavaScript and in Swift: the push-up's roll and lift, the dance's sway, the laugh's chuckle, the
  // hug's lean and the kiss's meeting of the mouths, then the arms)
  for (const [theirs, inJs, inSwift] of [
    ['const extension=(.54-.24*beat)*planted.get(\'L\').arm;', "const extension = (.54 - .24 * beat) * actor.planted.get('L').arm;", 'let stretch = (0.54 - 0.24 * beat) * (actor.planted["L"]?.arm ?? 0)'],
    ['const tilt=Math.atan2(dz,dy)+Math.acos(clamp(extension/Math.hypot(dy,dz),0,1));', 'const tilt = Math.atan2(dz, dy) + Math.acos(greenClamp(extension / Math.hypot(dy, dz), 0, 1));', 'let tilt = atan2(dz, dy) + acos(clamp(stretch / hypot(dy, dz), 0, 1))'],
    ['pivot.position.set(0,(.022-lowToe)*k,toeZ-newToeZ);', 'pivotPosition = [0, (.022 - lowToe) * k, toeZ - newToeZ];', 'pivotPosition = SIMD3(0, (0.022 - lowToe) * k, toeZ - newToeZ)'],
    ['turn(\'Spine1\',up,.22*beat*k);turn(\'Spine2\',forward,.12*accent*k);', "turn('Spine1', GREEN_UP, .22 * beat * k); turn('Spine2', GREEN_FORWARD, .12 * accent * k);", 'turn("Spine2", forward, 0.12 * accent * k)'],
    ['pivot.position.y=-.028*(1-accent*accent)*k;', '-.028 * (1 - accent * accent) * k', 'pivotPosition.y = -0.028 * (1 - accent * accent) * k'],
    ["const chuckle=activity==='laugh' ? .5+.32*beat+.18*Math.sin(2*tau*phase+.35) : 0;", "const chuckle = activity === 'laugh' ? .5 + .32 * beat + .18 * Math.sin(2 * Math.PI * 2 * phase + .35) : 0;", 'let chuckle = activity == "laugh" ? 0.5 + 0.32 * beat + 0.18 * sin(2 * tau * move.phase + 0.35) : 0'],
    ['const dx=(-.003-mouth.x)*k,dy=clamp(headHeight+delta*.5-.004-mouth.y,-.085,.085)*k;', 'const dx = (-.003 - mouth[0]) * k, dy = greenClamp(actor.headHeight + delta * .5 - .004 - mouth[1], -.085, .085) * k;', 'let dx = (-0.003 - mouth.x) * k, dy = clamp(actor.headHeight + delta * 0.5 - 0.004 - mouth.y, -0.085, 0.085) * k'],
    ['pivot.position.y=(delta<0?delta*.46:Math.min(.035,delta*.3))*k;', '(delta < 0 ? delta * .46 : Math.min(.035, delta * .3)) * k', 'pivotPosition.y = (delta < 0 ? delta * 0.46 : min(0.035, delta * 0.3)) * k'],
    ['const support=clamp((k-.42)/.58,0,1);', 'const support = greenClamp((k - .42) / .58, 0, 1)', 'let support = clamp((k - 0.42) / 0.58, 0, 1)'],
    ['const targetY=sy-(hug?.085:.16)+(role===0?.035:-.035)+clamp(partnerHeightDelta,-.24,.24)*.45;', 'const targetY = sy - (hug ? .085 : .16) + (role === 0 ? .035 : -.035) + greenClamp(partnerHeightDelta, -.24, .24) * .45;', 'let targetY = sy - (hug ? 0.085 : 0.16) + (role == 0 ? 0.035 : -0.035) + clamp(move.partnerHeightDelta, -0.24, 0.24) * 0.45'],
    ['turn(side+\'_Calf\',sideways,(.24+.22*wave)*k);', "turn(side + '_Calf', GREEN_SIDEWAYS, (.24 + .22 * wave) * k);", 'turn("\\(side)_Calf", sideways, (0.24 + 0.22 * wave) * k)'],
    ['z:toe.z-Math.sqrt(Math.max(0,length*length-(arm*.51)**2)),arm});', 'z: toe[2] - Math.sqrt(Math.max(0, length * length - (arm * .51) ** 2)), arm });', 'z: toe.z - max(0, reach * reach - (arm * 0.51) * (arm * 0.51)).squareRoot(), arm: arm)'],
    ['const along=(l1*l1-l2*l2+d*d)/(2*d);', 'const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)', 'let along = (l1 * l1 - l2 * l2 + d * d) / (2 * d)'],
  ]) {
    assert.ok(poses.includes(theirs), `green-poses.js: ${theirs}`);
    assert.ok(js.includes(inJs), `near-pose.mjs: ${inJs}`);
    assert.ok(swift.includes(inSwift), `GreenPose.swift: ${inSwift}`);
  }
  // -- the app: the moves go on their bodies, laid over after a gesture and before a tumble, the pivot into the top joint
  assert.ok(driveCore.includes('greens: GreenMove.moves(packed: numbers("nearGreen"))'));
  inOrder(poser, ['if let gesture = near.gesture, let rig = arms[b] {', 'if let move = near.green, let actor = greenActor(body: b) {',
    'pivot = GreenPose.pose(actor, parents: body.parents, chain: chain, locals: &locals, move: move)', 'if let fall = near.fall, let bones = tumbles[b] {',
    'joints[top] = Self.decompose((pivot ?? matrix_identity_double4x4) * chain * locals[top].matrix)', 'if let pivot { placed = placed.map { pivot * $0 } }'], 'NearBodies.swift posed');
});

test('Jefferson Street on the drive is jefferson.js\'s: its crab stands a car knocks loose and its pylons, planters, banners and bollards, asked through the Hyde pier as wharf-west/index.js asks them', () => {
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const game = read('waterfront/wharf-west/jefferson.js'), index = read('waterfront/wharf-west/index.js'), main = read('waterfront/main.js');
  const mine = read('visionos/core/jefferson.mjs'), places = read('visionos/core/place-contacts.mjs'), core = read('visionos/core/drive-core.mjs');
  const bake = read('visionos/tools/capture-scenery.mjs');
  // (the game's: a stand's item, each standing thing's circle and their order, its nearby and its knocks' source)
  inOrder(game, [
    "import {streetPoint, CRAB_STANDS, PYLONS, PLANTERS, PLANTER_R, BOLLARDS, BANNERS} from './jefferson-site.mjs';",
    'function crabStand(kit, labels, s, ground, near) {', 'const f = frame(s.x, s.off, y0), L = s.len, D = 1.05;',
    'boxAt(kit, f, 0, D / 2 - .06, L + .1, .08, 2.3, .62, C.red);',
    'function crabItem(s, i, ground) {', "const [x, z, h] = streetPoint(s.x, s.off), [, height, depth] = weightOf('crab-stand').size;",
    "return {key: 'crab-stand:' + i, kind: 'crab-stand', x, z, y: ground(x, z), yaw: Math.PI / 2 - h, size: [s.len, height, depth]};",
    'function pylon(kit, labels, s, ground) {', 'return {x: px, z: pz, r: .4};', 'function planter(kit, s, ground, near) {', 'return {x: px, z: pz, r: R + .05};',
    'function banner(kit, labels, s, ground) {', 'return {x: px, z: pz, r: .12};',
    'const stands = CRAB_STANDS.map((s, i) => crabItem(s, i, ground));',
    'for (const s of PYLONS) { const o = pylon(kit, labels, s, ground); if (near) obstacles.push(o); }',
    'for (const s of PLANTERS) { const o = planter(kit, s, ground, near); if (near) obstacles.push(o); }',
    'if (near) for (const s of BANNERS) obstacles.push(banner(kit, labels, s, ground));',
    'for (const s of BOLLARDS) {', "if (near) { kit.cylinder(px, y + .95, pz, .13, .06, C.bollard, 8); obstacles.push({x: px, z: pz, r: .14}); }",
    'lod.addLevel(layer, near ? 0 : 260);',
    'const all = obstacles.map((o) => ({...o, person: false}));',
    "g.translate(-it.x, -it.y, -it.z).rotateY(-it.yaw).computeBoundingSphere();",
    'pieces.add(it.key, looseStand(i), it);',
    'if (p.x < -2400 || p.x > -1640 || p.z < -1480 || p.z > -1320) return [];',
    'const close = (o) => Math.abs(p.x - o.x) < 6 && Math.abs(p.z - o.z) < 6;',
    'return [...all.filter(close), ...stands.filter((it) => close(it) && !knocks?.knocked(it.key))',
    '.flatMap((it) => footprint(it.x, it.z, it.yaw, it.size).map((c) => ({...c, person: false, ...(knocks ? {knock: it.key} : {})})))];',
    'loosen(k) {', 'knocks = k; seen = k.changes();',
    'k.add({near: (p, reach) => stands.filter((it) => Math.abs(it.x - p.x) < reach + 2 && Math.abs(it.z - p.z) < reach + 2)});',
  ], 'wharf-west/jefferson.js');
  // (the Hyde pier asks them after its own, on the drawn ground; main.js loosens them first of all the knockables' sources)
  // (since Dec 30 in steps; the wharf, wharf/index.js, a place main.js's start queue builds after its own sources, loosens them last)
  inOrder(index, ['const ground = (x, z) => meshGroundHeight(world, x, z);', 'const street = yield* jeffersonSteps(group, ground);', 'hydePier.nearby = (p) => [...own(p), ...street.nearby(p)];'], 'wharf-west/index.js');
  inOrder(main, ['const knocks = createKnocks({ floor: streetFloor, blocked: (x, z, r) => circleBlocked(world, x, z, r),', 'const furniture = params.get(\'furniture\') === \'0\' ? null : createStreetFurnitureLayer(scene, { knocks,',
    'const street = harborGrade.wrapRoadside(createRoadside(scene, route, world, curbs, roads, streetJson, knocks, standing, (x, z) => junctionTop(x, z) !== null));',
    "startQueue.later('wharf', LATE_SITES.wharf, (m) => m.wharfSteps(scene, { world, ground, waterY: sky.waterY, groundCover, assetRoot: CITY_ASSET_ROOT, knocks, floor: sidewalk }), r => { wharf = r; },"], 'main.js');
  inOrder(read('waterfront/wharf/index.js'), ['const west = yield* wharfWestSteps(scene, world, hydePier);', 'if (knocks) west.street.loosen(knocks);'], 'wharf/index.js');
  // (the core's, the same in its own spacing)
  inOrder(mine, [
    "import { streetPoint, CRAB_STANDS, PYLONS, PLANTERS, PLANTER_R, BOLLARDS, BANNERS } from '../../waterfront/wharf-west/jefferson-site.mjs';",
    "const [x, z, h] = streetPoint(s.x, s.off), [, height, depth] = weightOf('crab-stand').size;",
    "return { key: 'crab-stand:' + i, kind: 'crab-stand', x, z, y: ground(x, z), yaw: Math.PI / 2 - h, size: [s.len, height, depth] };",
    'for (const s of PYLONS) at(s, .4);', 'for (const s of PLANTERS) at(s, PLANTER_R + .05);', 'for (const s of BANNERS) at(s, .12);', 'for (const s of BOLLARDS) at(s, .14);',
    'const all = obstacles.map((o) => ({ ...o, person: false }));',
    'if (p.x < -2400 || p.x > -1640 || p.z < -1480 || p.z > -1320) return [];', 'const close = (o) => Math.abs(p.x - o.x) < 6 && Math.abs(p.z - o.z) < 6;',
    'return [...all.filter(close), ...stands.filter((it) => close(it) && !knocks?.knocked(it.key))',
    '.flatMap((it) => footprint(it.x, it.z, it.yaw, it.size).map((c) => ({ ...c, person: false, ...(knocks ? { knock: it.key } : {}) })))];',
    'k.add({ near: (p, reach) => stands.filter((it) => Math.abs(it.x - p.x) < reach + 2 && Math.abs(it.z - p.z) < reach + 2) });',
  ], 'core/jefferson.mjs');
  inOrder(places, ['const hyde = street ? (p) => { const own = hydePier(p), props = street.nearby(p); return props.length ? (own.length ? own.concat(props) : props) : own; } : hydePier;',
    'const asks = [westBluff, lagoonWalk, turnaround, hyde, bakeryCourt, wharfWheels, skyStarBoarding, pier41Plaza, littleEmbarcadero];'], 'core/place-contacts.mjs');
  inOrder(core, [
    "const knocks = harness ? createKnocks() : createKnocks({ floor: (x, z) => ground(x, z) + CURB_BASE_LIFT + tyre(x, z), blocked: (x, z, r) => circleBlocked(world, x, z, r), people: knockPeople });",
    'const jefferson = harness ? null : context?.jefferson !== undefined ? context.jefferson : context?.roads ? null : slice.placeContacts ? createJefferson((x, z) => meshGroundHeight(world, x, z)) : null;',
    'knocks.add({', 'street: jefferson,', 'if (cones.length) knocks.add({', 'jefferson?.loosen(knocks);',
    'for (const item of [...light, ...docked, ...(runClub ? runClub.items : []), ...(kit ? kit.items : []), ...sets, ...stallItems, ...(jefferson ? jefferson.stands : [])]) {',
  ], 'core/drive-core.mjs');
  // (the scenery pack: the LOD's near level only, each stand's triangles held under its key)
  inOrder(bake, ["export const JEFFERSON_FAR = /^Wharf west: [^/]*\\/Jefferson Street props\\/.*, far$/;", 'if (PARK_GROUND.test(o.path.split(\'/\')[0]) || JEFFERSON_FAR.test(o.path)) continue;',
    "for (const F of holdJeffersonStands(objects, geo)) furnished.set('jefferson|' + F.id, F);"], 'capture-scenery.mjs');
});

test('Jefferson Street\'s sidewalk crowd on the drive is crowd.js\'s: its plan, its poses on the game\'s clock, and those near met as near-crowd.js meets them, for the crowd\'s tumble', () => {
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const game = read('waterfront/wharf-west/crowd.js'), near = read('waterfront/park-life/near-crowd.js'), main = read('waterfront/main.js'), street = read('waterfront/wharf-west/jefferson.js');
  const wheels = read('waterfront/pier45/wharf-wheels.js'), parkIndex = read('waterfront/park-life/index.js');
  const mine = read('visionos/core/jefferson-crowd.mjs'), shared = read('visionos/core/near-crowd.mjs'), core = read('visionos/core/drive-core.mjs'), bridge = read('visionos/core/bridge.mjs');
  // (the plan, word for word in both)
  const PLAN = [
    'export function crowdPlan(count = 84) {', 'const span = STREET.east - STREET.west;', 'for (let i = 0; i < count; i++) {', 'const [off, dir] = LANES[i % LANES.length];',
    "kind: 'walk', seed: 7100 + i, off: off + (rand(i, 3) - .5) * .5, dir,", 'x0: STREET.west + 6 + rand(i, 1) * (span - 12), speed: 1.05 + rand(i, 2) * .45,',
    'height: 1.55 + rand(i, 4) * .35, build: rand(i, 5) * 1.4 - .6,',
    'for (const [k, s] of CRAB_STANDS.entries()) for (let j = 0; j < (k % 2 ? 2 : 3); j++) {',
    "people.push({kind: 'stand', seed: 8300 + n, x: s.x + (j - 1) * .75 + (rand(n, 1) - .5) * .3, off: s.off - .95 - (j % 2) * .45,",
    'face: 0, height: 1.5 + rand(n, 4) * .4, build: rand(n, 5) * 1.4 - .6, photo: false});',
    'for (let j = 0; j < 6; j++) {',
    "people.push({kind: 'stand', seed: 9100 + n, x: -1935 + j * 1.3 - 3, off: 6.8 + (j % 2) * .8, face: .4 - j * .1,",
    'height: 1.5 + rand(n, 4) * .4, build: rand(n, 5) * 1.4 - .6, photo: j % 3 === 0, sign: true});',
  ];
  inOrder(game, PLAN, 'wharf-west/crowd.js');
  inOrder(mine, PLAN, 'core/jefferson-crowd.mjs');
  // (the cast and each frame's places and poses: the game's lines, the core's the same ones where its order allows)
  const DRAW = [
    'const m = crowdMember(p.seed, {slot, height: p.height, build: p.build});', 'return {...p, m, d: m.d, entry: {m}};',
    'const run = ((p.x0 - STREET.west + p.dir * p.speed * seconds) % span + span) % span;', 'x = STREET.west + run; off = p.off;',
    'heading = p.dir > 0 ? east : east + Math.PI;', 'pose = walk(p.d, seconds * p.speed / (.58 * p.d.H / 1.72) / 2 + rand(p.seed, 9));',
    'heading = Math.atan2(SIGN.x - sx, -(SIGN.z - sz));', '} else heading = east - Math.PI / 2 + p.face;', 'pose = alive(stand(p.d), seconds, p.seed);',
    'pose.handR = side(1, .05 * p.d.H, .18 * p.d.H, -.32 * p.d.H), pose.handL = side(-1, .05 * p.d.H, .18 * p.d.H, -.32 * p.d.H);',
    'here.push(Object.assign(p.entry, {wx, wy: (',
  ];
  inOrder(game, [...DRAW, 'if (Math.hypot(wx - eye.x, wz - eye.z) > LIVE_M) continue;', 'export const LIVE_M = 230;', 'const LIFT = .02;'].sort((a, b) => game.indexOf(a) - game.indexOf(b)), 'wharf-west/crowd.js (draw)');
  for (const line of DRAW) assert.ok(mine.includes(line), `core/jefferson-crowd.mjs: ${line}`);
  assert.ok(game.includes('if (p.photo && phones) Object.assign(pose, photoArms(p.d, seconds, p.seed));') && game.includes('else if (p.photo) pose.handR'), 'crowd.js: the photographers\' arms without phones');
  inOrder(wheels, ['export const SIGN = {x:-1937.98,z:-1423.65,heading:-Math.atan2(.565,.825)};'], 'pier45/wharf-wheels.js');
  assert.ok(mine.includes('const SIGN = {x:-1937.98,z:-1423.65,heading:-Math.atan2(.565,.825)};'));
  // (near-crowd.js: somebody of a crowd, their breath, and the meeting with the car: word for word)
  const NEAR = [
    'export function crowdMember(seed, { slot, height, build, look = {} }) {', 'const n = CROWD_FILES.length;',
    'if (slot !== undefined) seed += 8 * (n + characterFor(slot) - (seed >>> 3) % n);', "const m = { kind: 'adult', role: 'visitor', seed, d: bodyDims({ height, build }) };",
    'm.look = Object.assign(lookLike(m), look);',
    'export function alive(pose, t, seed) {', 'const a = (seed % 97) / 97 * TAU, slow = Math.sin(t * 0.43 + a) + 0.6 * Math.sin(t * 0.171 + 2.3 * a);',
    'cBend: (pose.cBend ?? 0) + 0.012 * Math.sin(t * 1.5 + a),', 'cTurn: (pose.cTurn ?? 0) + 0.035 * slow,', 'hTurn: (pose.hTurn ?? 0) + 0.2 * slow,',
    'hNod: (pose.hNod ?? 0) + 0.04 * Math.sin(t * 0.61 + 1.7 * a) };',
    "if (e.dist > FOLKS_M || m.kind !== 'adult') { if (m.person) m.person.fall = null; return e; }",
    "const w = m.person ??= { id: nextId++, type: 'walker', knockable: true, v: 0, pointsNow: () => m.drawn && pointsOf(m.drawn.j, m.d, m.drawn.at) };",
    'folks.push(w);', 'if (!w.fall) { w.x = x; w.y = y; w.z = z; w.heading = heading; return e; }', 'Object.assign(w.fall.home, { x, z, heading });',
    'body = w.fall.points ?? upright(w, floor);',
  ];
  inOrder(near, NEAR, 'park-life/near-crowd.js');
  // (core/near-crowd.mjs, which every place's crowd shares: the same, its persons numbered by the drive's own counter)
  inOrder(shared, NEAR.map((line) => line.replace('id: nextId++', 'id: ids.next++')), 'core/near-crowd.mjs');
  assert.ok(shared.includes('const floor = floorAt ? y + floorAt(w.x, w.z) - floorAt(x, z) : y, body = w.fall.points ?? upright(w, floor);'));
  assert.ok(mine.includes("import { crowdMember, alive, crowdIds, createCrowdMeeting, drawFigure, restLayout, packFigures, NEAR_CROWD } from './near-crowd.mjs';"));
  inOrder(near, ['const FOLKS_M = 70;', 'let nextId = 8e6, floorAt = null;', 'for (const e of entries) e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);',
    'entries = entries.map((e) => meet(e, yaw));', 'const j = e.body ? jointsOf(e.body, e.m.d, e.at) : solvePose(e.m.d, e.pose);',
    'if (e.m.person) e.m.drawn = { j, at: e.at ?? { x: e.m.person.x, y: e.m.person.y, z: e.m.person.z, heading: e.m.person.heading } };',
    'if (!body || near.coming?.(e.m)) figures.person([e.wx, e.wy, e.wz], e.wh, j, e.m.d, e.m.look);'], 'park-life/near-crowd.js (draw)');
  assert.ok(mine.includes('for (const e of here) e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);') && mine.includes('const entries = here.map((e) => meeting.meet(e, 0));'), 'core/jefferson-crowd.mjs: the distances, then meet');
  for (const line of ['const j = e.body ? jointsOf(e.body, e.m.d, e.at) : solvePose(e.m.d, e.pose);',
    'if (e.m.person) e.m.drawn = { j, at: e.at ?? { x: e.m.person.x, y: e.m.person.y, z: e.m.person.z, heading: e.m.person.heading } };',
    'recorder.fig.person([e.wx, e.wy, e.wz], e.wh, j, e.m.d, e.m.look);']) assert.ok(shared.includes(line), `core/near-crowd.mjs: ${line}`);
  // (the far spacing is the park's own rule, and the street hands the crowd its ground; main.js its clock, its floor, the fallen's floor and the tumble's others)
  inOrder(parkIndex, ['const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;'], 'park-life/index.js');
  inOrder(street, ['const crowd = addCrowd(group, ground);'], 'wharf-west/jefferson.js');
  // (since Dec 30 the wharf, wharf/index.js, hands the crowd its clock and floor: main.js's seconds and sidewalk; its update after stepCrowds)
  inOrder(read('waterfront/wharf/index.js'), ['const time = { now: 0 };', 'Object.assign(west.street.crowd, { clock: () => time.now, floor });', 'update(camera, night, seconds) {', 'time.now = seconds;', 'west.update(camera);'], 'wharf/index.js (the street crowd)');
  inOrder(main, ['promenade.state.others = runClub.people().concat(trailLife.cyclists(), parkLifeCode?.parkFolks() ?? [], crowdFolks(), race?.fans?.() ?? []);',
    'stepCrowds(camera, seconds, (x, z) => sidewalk(x, z) ?? ground(x, z));', 'wharf?.update(camera, rideLight, seconds);'], 'main.js (the street crowd)');
  inOrder(core, ['const crowdNumbers = crowdIds();', '? createJeffersonCrowd({ ground: terrainGround, floor: sidewalkTop, road: ground, grounded: sliceGround, ids: crowdNumbers })',
    "crowd.others = (runClub ? runClub.people() : NO_ONE).concat(trailLife ? trailLife.cyclists() : NO_ONE, parkLife?.folks() ?? NO_ONE, ...placeCrowds.map((c) => c.folks()));",
    'parkLife?.step(DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, { x: car.x, z: car.z, speed: car.speed });',
    'jeffersonCrowd?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z });'], 'drive-core.mjs (the street crowd)');
  assert.ok(bridge.includes('parkLifeVersion: () => core.parkLifeVersion(),'));
});

test('Aquatic Park\'s people on the drive are life.js\'s: their spots, the walkers\' paces, each frame\'s places and poses, livingCrowd\'s rule and the site\'s detail', () => {
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const game = read('waterfront/aquatic-park/life.js'), near = read('waterfront/park-life/near-crowd.js'), landmarks = read('waterfront/marina-landmarks/index.js');
  const main = read('waterfront/main.js'), parkIndex = read('waterfront/park-life/index.js');
  const mine = read('visionos/core/aquatic-life.mjs'), shared = read('visionos/core/near-crowd.mjs'), core = read('visionos/core/drive-core.mjs');
  // (lifeSpots, paceOf and aquaticLife's cast and people(t): every line of the game's in the core, in order)
  const body = (text, from, to) => { const a = text.indexOf(from), b = text.indexOf(to, a); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return text.slice(a, b + to.length); };
  const lines = (text) => text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('/**') && !l.startsWith('*'));
  const SPOTS = lines(body(game, 'const face = (fx, fz) => Math.atan2(fx, -fz);', '  return m;\n}'));
  assert.ok(SPOTS.length > 50, `${SPOTS.length} lines of lifeSpots and paceOf`);
  inOrder(mine, SPOTS, 'core/aquatic-life.mjs (lifeSpots, paceOf)');
  const CAST = lines(body(game, 'const cast = lifeSpots().map((p, slot) => {', '    return cast;\n  };'));
  assert.ok(CAST.length >= 14, `${CAST.length} lines of the cast and people(t)`);
  inOrder(mine, CAST, 'core/aquatic-life.mjs (the cast, people(t))');
  inOrder(game, ["import { lie, sit, sitBench, stand, walk } from '../park-life/moves.mjs';", "import { seatingBanks, standPoint, standTop } from './stands-site.mjs';",
    "import { STEPS, beachY, lowerWalkY, shoreAt } from './site.mjs';", "import { BOATS, TOWELS, stream, towelSpot, waterEdge } from './life-geometry.js';",
    'livingCrowd(group, figures, people, { centre: [-2660, -1240], radius: 230 });'], 'aquatic-park/life.js');
  assert.ok(mine.includes('centre: [-2660, -1240], radius: 230,'));
  // (near-crowd.js: livingCrowd's step and thereAndBack, word for word where the core has them)
  inOrder(near, ['export function livingCrowd(parent, figures, people, { centre, radius = 130, far = null, on = bodiesHere(), bodies = null, drawn = null, shade, max, knock }) {',
    'if (far) figures.group.visible = false; else crowd.draw(people(0), null, 0);',
    'let here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;', 'for (let o = parent; here && o; o = o.parent) here = o.visible;',
    'if (here) crowd.draw(people(t), camera, dt);', 'else if (close) { crowd.rest(); if (!far) crowd.draw(people(t), null, 0); }', 'close = here;',
    'export function stepCrowds(camera, t, floor = null) {', 'floorAt = floor;'], 'park-life/near-crowd.js (livingCrowd)');
  assert.ok(mine.includes('let here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;') && mine.includes('close = here;'));
  const AND_BACK = lines(body(near, 'export function thereAndBack(t, length, speed, stop = 1.6) {', '\n}'));
  inOrder(shared, AND_BACK, 'core/near-crowd.mjs (thereAndBack)');
  // (marina-landmarks/index.js: the site, its detail's rule by the car, and where the people go)
  inOrder(landmarks, ["'aquatic-park': { centre: [-2660, -1250], radius: 235, detailRange: 215 },", '  near: 420,',
    'const d = Math.max(0, Math.hypot(car.x - s.centre[0], car.z - s.centre[1]) - s.radius);', 's.detail.visible = d < Math.min(s.detailRange ?? Infinity, budget.near);'], 'marina-landmarks/index.js');
  assert.ok(landmarks.includes("if (life) sites['aquatic-park'].detail.add(life.group);"));
  assert.ok(mine.includes('site: Object.freeze({ centre: [-2660, -1250], radius: 235, detailRange: 215 }), near: 420,'));
  assert.ok(mine.includes('const d = Math.max(0, Math.hypot(car.x - site.centre[0], car.z - site.centre[1]) - site.radius);'));
  inOrder(parkIndex, ['const LAZY_M = 62, LAZY_EVERY = 3, FARTHER_M = 110, FARTHER_EVERY = 5;'], 'park-life/index.js');
  // (main.js: the living crowds stepped once a frame on the game's clock, fallen on the sidewalk or the road's ground)
  inOrder(main, ['stepCrowds(camera, seconds, (x, z) => sidewalk(x, z) ?? ground(x, z));'], 'main.js');
  inOrder(core, ['const crowdNumbers = crowdIds();', '? createAquaticLife({ floorAt: (x, z) => sidewalkTop(x, z) ?? ground(x, z), ids: crowdNumbers })',
    'const placeCrowds = [...cableLineCrowds, turnaroundCrowd, jeffersonCrowd, aquaticLife].filter(Boolean);',
    'crowd.others = (runClub ? runClub.people() : NO_ONE).concat(trailLife ? trailLife.cyclists() : NO_ONE, parkLife?.folks() ?? NO_ONE, ...placeCrowds.map((c) => c.folks()));',
    'aquaticLife?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, car);',
    'jeffersonCrowd?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z });'], 'drive-core.mjs (the cove\'s people)');
});

test('the Presidio\'s Lombard Gate site still meets the car as presidio-frontages/site.mjs and main.js have it', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const main = read('waterfront/main.js'), site = read('waterfront/presidio-frontages/site.mjs'), core = read('visionos/core/drive-core.mjs');
  // -- main.js: made once on the route's kerbs; first in the kerb contact; its things after the places' and Jefferson Street's
  inOrder(main, ["import { createPresidioSite, curbRoads, REPLACED_BUILDINGS as presidioReplacements } from './presidio-frontages/site.mjs';",
    'const { routeCurbs, northSegments } = waterfrontCurbs(northRoute, roads, world, route);',
    'const presidio = createPresidioSite({ world, roads, routeCurbs });',
    'const curbs = harborGrade.wrapCurbs({', 'const curb = presidio.contact(x, z) || pavement.contact(x, z);'], 'main.js (made, kerbs)');
  inOrder(main, ['...(wharf?.nearby(point) ?? []), ...street.nearby(point), ...presidio.nearby(point), ...(arguello?.nearby(point) ?? []),'], 'main.js nearbyObjects');
  // -- the site module: what the core calls, as it is (made from roads, world and the route's kerbs; contact and nearby)
  inOrder(site, ['export function createPresidioSite({ world, roads, routeCurbs }) {', 'const cuts = routeCurbs ? curbCuts(routeCurbs, roads, world) : [];',
    'function contact(x, z) {', 'function nearby(car, reach = 12) {',
    'site, cuts, curbFill, surfaces, contact, surfaceKind, paved, obstacles, nearby, parkedCars, terminusParkedCars,'], 'presidio-frontages/site.mjs');
  // -- the core: the same module on the slice's world, streets and route kerbs; first in the kerb contact; after the places' things
  inOrder(core, ["import { createPresidioSite, curbRoads } from '../../waterfront/presidio-frontages/site.mjs';",
    'const curbs = context?.curbs ?? trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });',
    'const presidio = harness ? null : context?.presidio !== undefined ? context.presidio : createPresidioSite({ world, roads, routeCurbs: curbs });',
    'const presidioContact = presidio ? presidio.contact : () => 0;',
    'const curb = presidioContact(x, z) || pavement(x, z);',
    '...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point),',
    '...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car),'], 'drive-core.mjs');
});

test('the riders waiting in the Hyde and Beach turnaround\'s queue are still turnaround.js\'s and standingCrowd\'s, made after the cable car line\'s crowds and before the other places\'', async () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const lines = (text) => text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('/**') && !l.startsWith('*'));
  const body = (text, from, to) => { const a = text.indexOf(from), b = text.indexOf(to, a); assert.ok(a >= 0 && b > a, `${from} .. ${to}`); return text.slice(a, b + to.length); };
  const turnaround = read('waterfront/hyde-pier/turnaround.js'), near = read('waterfront/park-life/near-crowd.js'), main = read('waterfront/main.js');
  const mine = read('visionos/core/turnaround-crowd.mjs'), standing = read('visionos/core/standing-crowd.mjs'), core = read('visionos/core/drive-core.mjs');
  // -- turnaround.js: queueRiders word for word, and the spots and centre it hands standingCrowd
  const QUEUE = lines(body(turnaround, 'export function queueRiders(line=queue,start=10.5,step=1.2){', '  return out;\n}'));
  assert.ok(QUEUE.length >= 12, `${QUEUE.length} lines of queueRiders`);
  inOrder(mine, QUEUE, 'core/turnaround-crowd.mjs (queueRiders)');
  assert.ok(turnaround.includes("standingCrowd(group,'Riders waiting near',queueRiders().map(([x,z,heading],i)=>({x,y:ground(x,z)+.38,z,heading,seed:52000+i*1223})),queue[4],waiting);"));
  assert.ok(turnaround.includes('const ground=(x,z)=>meshGroundHeight(world,x,z);'));
  assert.ok(mine.includes('queueRiders().map(([x,z,heading],i)=>({x,y:ground(x,z)+.38,z,heading,seed:52000+i*1223}))'));
  assert.ok(mine.includes('centre: queue[4], radius: STANDING_RADIUS_M,') && standing.includes('export const STANDING_RADIUS_M = 110;'));
  // -- near-crowd.js standingCrowd's cast and people(t), and livingCrowd's step with a far group
  inOrder(near, ['export function standingCrowd(parent, name, spots, centre, far, on = bodiesHere()) {',
    'const m = crowdMember(p.seed, { slot, height: 1.56 + 0.28 * rand(p.seed, 1), build: 1.4 * rand(p.seed, 2) - 0.7 });',
    'return { m, wx: p.x, wy: p.y, wz: p.z, wh: p.heading, pose: stand(m.d) };',
    'for (const e of cast) e.pose = alive(stand(e.m.d), t, e.m.seed);', '}, { centre, radius: 110, far, on });'], 'near-crowd.js standingCrowd');
  inOrder(near, ['let here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;',
    'if (here) crowd.draw(people(t), camera, dt);', 'else if (close) { crowd.rest(); if (!far) crowd.draw(people(t), null, 0); }',
    'if (far) { figures.group.visible = here; far.visible = !here; }'], 'near-crowd.js livingCrowd');
  inOrder(standing, ['const m = crowdMember(p.seed, { slot, height: 1.56 + 0.28 * rand(p.seed, 1), build: 1.4 * rand(p.seed, 2) - 0.7 });',
    'return { m, wx: p.x, wy: p.y, wz: p.z, wh: p.heading, pose: stand(m.d) };', 'for (const e of cast) e.pose = alive(stand(e.m.d), t, e.m.seed);',
    'const here = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 150)) < radius;'], 'core/standing-crowd.mjs');
  assert.ok(mine.includes('return createStandingCrowd({ spots: turnaroundSpots(ground), centre, standInM: drawM, floorAt, ids, lazy, group: { id: group, activity, venue } });'));
  // -- since Dec 30 the wharf (wharf/index.js) makes the turnaround before Jefferson Street (wharf west), and main.js's start queue
  // builds the wharf after the cable cars (made as main.js starts) and before the Marina's landmarks (the cove's people: queued once
  // the harbor is built, farther from the Ferry Building, nearest first); the living crowds stepped in the order they were made
  inOrder(read('waterfront/wharf/index.js'), ['const turnaround = yield* turnaroundSteps(scene, world, { line: true });', 'const west = yield* wharfWestSteps(scene, world, hydePier);'], 'wharf/index.js (made)');
  inOrder(main, ['const cablecars = createCablecars(scene, { roads, ground, site: turnaroundSite,', "startQueue.later('wharf', LATE_SITES.wharf,", "startQueue.later('harbor', LATE_SITES.harbor,",
    "startQueue.later('marina-landmarks', LATE_SITES.fortMason,", 'stepCrowds(camera, seconds, (x, z) => sidewalk(x, z) ?? ground(x, z));'], 'main.js (made, stepped)');
  {
    const { LATE_SITES } = await import('../../waterfront/air-perf/start-queue.js');
    const from = (site) => Math.hypot(site[0], site[1]);
    assert.ok(from(LATE_SITES.wharf) < from(LATE_SITES.harbor), 'the wharf is nearer the Ferry Building than the harbor, which the landmarks follow');
  }
  assert.ok(read('waterfront/air-perf/start-queue.js').includes('nearest to the camera first'));
  // -- the core: the cable car line's crowds, then the turnaround's, on the turnaround's ground; stepped before the cove's people
  inOrder(core, ['const crowdNumbers = crowdIds();',
    '? createTurnaroundCrowd({ ground: terrainGround, floorAt: (x, z) => sidewalkTop(x, z) ?? ground(x, z), ids: crowdNumbers })',
    '? createJeffersonCrowd(', ': createCableLineCrowds(', '? createAquaticLife(',
    'const placeCrowds = [...cableLineCrowds, turnaroundCrowd, jeffersonCrowd, aquaticLife].filter(Boolean);',
    'for (const line of cableLineCrowds) line.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z });',
    'turnaroundCrowd?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z });',
    'aquaticLife?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, car);'], 'drive-core.mjs');
});

test('the cable car line\'s waiting lines still turn into real people near the camera as cable-car/index.js has them, and the app leaves their simple figures out', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const index = read('waterfront/cable-car/index.js'), mine = read('visionos/core/cable-line-crowds.mjs'), core = read('visionos/core/drive-core.mjs');
  const cars = read('visionos/core/cable-cars.mjs'), kit = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/CableCars.swift');
  const session = read('visionos/FogCityVision/Sources/DriveSession.swift');
  // -- index.js: the lines split where two people stand over 50 m apart, each handed to standingCrowd round its middle
  // person, its simple figures left out while the crowd stands there; the queue people laid out before draw turns them
  const RAIL = 'const rail = queues.findIndex((q, k) => k && Math.hypot(q.x - queues[k - 1].x, q.z - queues[k - 1].z) > 50);';
  for (const line of [RAIL,
    'const waiting = [queues.slice(0, rail), queues.slice(rail)].map((line, n) => {',
    'const far = { visible: true }, { x, z } = line[line.length >> 1];',
    "standingCrowd(group, 'cable car line ' + n, line.map((q, k) => ({ x: q.x, y: q.y, z: q.z, heading: -q.yaw - Math.sin((k + n * rail) * 2.3) * 0.4, seed: 63000 + n * 9001 + k * 1123 })), [x, z], far);",
    'if (!waiting[k < rail ? 0 : 1].visible) return; // (real people stand there: standingCrowd below)',
    'local.makeRotationY(qp.yaw + Math.sin(k * 2.3) * 0.4).setPosition(qp.x, qp.y, qp.z);',
  ]) assert.ok(index.includes(line), `cable-car/index.js: ${line}`);
  // -- the core: the same split and spots from the queue rows (each row's turn, negated), standing crowds drawn only while live
  assert.ok(mine.includes(RAIL));
  for (const line of ['return [queues.slice(0, rail), queues.slice(rail)].map((line, n) => {', 'const { x, z } = line[line.length >> 1];',
    'spots: line.map((q, k) => ({ x: q.x, y: q.y, z: q.z, heading: -q.turned, seed: 63000 + n * 9001 + k * 1123 }))', 'spots: l.spots, centre: l.centre, standInM: 0, floorAt, ids, lazy,'])
    assert.ok(mine.includes(line), `core/cable-line-crowds.mjs: ${line}`);
  assert.ok(cars.includes('queues.forEach((qp, k) => out.push(qp.x, qp.y, qp.z, qp.yaw + Math.sin(k * 2.3) * 0.4, (k * 3 + 1) % CABLE_PEOPLE.clothes, (k * 2) % CABLE_PEOPLE.skin));'), 'core/cable-cars.mjs: the rows turned as draw turns them');
  assert.ok(core.includes(': createCableLineCrowds({ rows: cable.queues, floorAt: (x, z) => sidewalkTop(x, z) ?? ground(x, z), ids: crowdNumbers });'));
  assert.ok(core.includes('queues: { fields: CABLE_QUEUE_FIELDS, rows: cable.queues, lines: cableQueueLines(cable.queues) },'));
  // -- the app: a line's rows left out while its group is drawn, the groups only while the park's are drawn at all
  assert.ok(kit.includes('for line in queues.lines ?? [] where standing.contains(line.group) {') && kit.includes('if !hidden[k], near(rows[at], rows[at + 2]) {'), 'CableCars.swift');
  assert.ok(session.includes('let standing: Set<Int> = parkLife == nil ? [] : Set((out.parkLife?.groups ?? []).map { $0.id })') && session.includes('cableCars?.update(out.cableCars, crew: out.cableCrew, viewer: e, standing: standing)'), 'DriveSession.swift');
});

test('the bike-share stations\' bikes and rows of docks are still the knocks\' things as bike-share-layer.js makes, offers and draws them, and the core and the pack take them so', async () => {
  const layer = read('waterfront/bike-share-layer.js'), main = read('waterfront/main.js');
  const mine = read('visionos/core/bike-share.mjs'), core = read('visionos/core/drive-core.mjs'), walkers = read('visionos/core/walkers.mjs');
  const build = read('visionos/tools/build-core.mjs'), capture = read('visionos/tools/capture-scenery.mjs'), exporter = read('visionos/tools/game-walkers.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 140)}`);
      else from = at + 1;
    }
  };
  // -- the layer: the close-up model's bikes found by name, the station's root, its things offered once that model has come (asked
  // within BIKE_SHARE_LOD1_M of the camera), the struck ones drawn at knockedMatrix
  const { BIKE_SHARE_LOD1_M } = await import('../../waterfront/bike-share-layer.js');
  const { BIKE_NEAR_M, BIKE_ROW_M } = await import('../core/bike-share.mjs');
  assert.equal(BIKE_NEAR_M, BIKE_SHARE_LOD1_M);
  inOrder(layer, [
    'function ensure(entry, lod) {', "template(entry.plan.file + (lod ? '_lod1.glb' : '.glb')).then((src) => {", 'entry[key] = src.clone();',
    'if (!lod) entry.bikes = entry[key].children.flatMap(function find(o) { return /^bike_\\d+$/.test(o.name) ? [o] : o.children.flatMap(find); });',
    'entry.root.add(entry[key]);',
    'function replan(position) {', 'const root = new T.Group();', 'root.position.set(st.x, st.y, st.z);', "root.rotation.order = 'YZX';", 'root.rotation.set(0, st.yaw, st.tilt);',
    'function items(entry) {', 'const { plan: st, root, bikes, lod0 } = entry;', 'if (!bikes?.length || !lod0) return [];', 'root.updateMatrixWorld();',
    'const out = entry.items ??= bikes.map((bike) => {', 'bike.parent.localToWorld(spot.copy(bike.position));',
    "return { key: 'bike-share/' + st.id + '/' + bike.name, kind: 'share-bike', x: spot.x, y: spot.y, z: spot.z, yaw: st.yaw };",
    "entry.row ??= { key: 'bike-share/' + st.id, kind: 'bike-dock-row', x: st.x, y: st.y, z: st.z, yaw: st.yaw, size: [st.len, 1.05, .5], parts: out };",
    'return [entry.row, ...out];',
    'knocks?.add({', 'near(point, reach) {',
    'for (const entry of placed.values()) if (Math.abs(entry.plan.x - point.x) < reach + 9 && Math.abs(entry.plan.z - point.z) < reach + 9)',
    'for (const it of items(entry)) if (Math.hypot(it.x - point.x, it.z - point.z) < reach + (it.parts ? 9 : 1.2)) out.push(it);',
    'function drawLoose() {', 'inverse.copy(entry.lod0.matrixWorld).invert();',
    'if (pose) { any = true; node.matrixAutoUpdate = false; knockedMatrix(pose, node.matrix).premultiply(inverse); node.matrixWorldNeedsUpdate = true; }',
    'entry.bikes.forEach((bike, i) => show(bike, entry.items[i]));', "show(entry.lod0.getObjectByName(entry.plan.file + '_base'), entry.row);",
    'function write(position) {', 'const lod = d2 > BIKE_SHARE_DRAW_M ** 2 ? -1 : d2 > BIKE_SHARE_LOD1_M ** 2 && !entry.loose ? 1 : 0;', 'if (lod >= 0) ensure(entry, lod);',
    'if (frame++ % 15 === 0) replan(position);', 'drawLoose();', 'if ((position.x - last.x) ** 2 + (position.z - last.z) ** 2 > 4) write(position);',
  ], 'bike-share-layer.js');
  // (main.js: the layer made after the furniture layer, before the run club: the second source of the knockables)
  inOrder(main, ["const furniture = params.get('furniture') === '0' ? null : createStreetFurnitureLayer(scene, { knocks,",
    "const bikeShare = params.get('bikeshare') === '0' ? null : createBikeShareLayer(scene, { knocks,", 'const runClub = createRunClub(scene,ground,marinaSeed,knocks);'], 'main.js');
  // (the exporter reads the close-up models' nodes as the layer finds the bikes, and follows those lines)
  const { BIKE_MODEL_LINES } = await import('../tools/game-walkers.mjs');
  for (const line of BIKE_MODEL_LINES) inOrder(layer, [line], 'bike-share-layer.js (the exporter\'s lines)');
  inOrder(exporter, ['export function bikeStationModels() {', "followed('waterfront/bike-share-layer.js', BIKE_MODEL_LINES);", 'for (const file of Object.values(STATION_FILES)) {',
    "const nodes = [], wanted = (n) => /^bike_\\d+$/.test(n.name) || n.name === file + '_base';",
    'bike: { stations, lengths: bike.lengths, reach: Math.ceil(stationReach), models: bikeStationModels() },'], 'tools/game-walkers.mjs');
  // -- the core's: the same root and the same sums, over the record's nodes, its near the layer's, its things offered from the first
  // frame the cab is that near
  inOrder(mine, ["import * as T from 'three';", 'export const BIKE_NEAR_M = 45;', 'export const BIKE_ROW_M = 9;',
    'const root = new T.Group();', 'root.position.set(st.x, st.y, st.z);', "root.rotation.order = 'YZX';", 'root.rotation.set(0, st.yaw, st.tilt);',
    'root.add(scene);', 'root.updateMatrixWorld();', 'const find = (o) => (/^bike_\\d+$/.test(o.name) ? [o] : o.children.flatMap(find));',
    'const bikes = scene.children.flatMap(find).map((bike) => {', 'bike.parent.localToWorld(spot.copy(bike.position));',
    "const it = { key: 'bike-share/' + st.id + '/' + bike.name, kind: 'share-bike', x: spot.x, y: spot.y, z: spot.z, yaw: st.yaw };",
    "const row = { key: 'bike-share/' + st.id, kind: 'bike-dock-row', x: st.x, y: st.y, z: st.z, yaw: st.yaw, size: [st.len, 1.05, .5], parts: bikes };",
    "const base = scene.getObjectByName(st.file + '_base');", 'return [entry.row, ...entry.bikes];',
    'near(point, reach) {', 'for (const st of docks.placed()) if (Math.abs(st.x - point.x) < reach + 9 && Math.abs(st.z - point.z) < reach + 9)',
    'for (const it of itemsOf(st)) if (Math.hypot(it.x - point.x, it.z - point.z) < reach + (it.parts ? 9 : 1.2)) out.push(it);',
    'for (const st of docks.placed()) if ((st.x - position.x) ** 2 + (st.z - position.z) ** 2 <= BIKE_NEAR_M ** 2) near.add(st);'], 'core/bike-share.mjs');
  assert.equal(BIKE_ROW_M, 9);
  inOrder(walkers, ['fixtures, docks, patios, walkers, held,', 'bikeModels: record.bike?.models ?? null,'], 'core/walkers.mjs');
  inOrder(build, ["'waterfront/promenade/ferry-stalls.js',", "'visionos/core/bike-share.mjs',"], 'build-core.mjs (REAL_THREE)');
  inOrder(core, [
    "import { createBikeShare, BIKE_ROW_M } from './bike-share.mjs';",
    'const knocks = harness ? createKnocks() : createKnocks({',
    'const flung = new Map(), knockYaw = new Map(), knockRest = new Map();',
    'knocks.add({', '// (street-furniture-layer.js: the layer\'s source of knockables, item for item)',
    'let bikeShare = null;', 'if (!harness) knocks.add({ near: (point, reach) => (bikeShare ? bikeShare.source.near(point, reach) : []) });',
    'const runClub = harness ? null : context?.runClub !== undefined ? context.runClub : context?.roads ? null : createRunClub(ground, { knocks, social: greenVisitors });',
    'function knockDrawn(pose, yaw, rest = null) {', 'if (rest) {', 'const [a, b, c, d] = rest;',
    'return { at, turn: [x * d - w * a - y * c + z * b, y * d - w * b + x * c - z * a, z * d - w * c - x * b + y * a, w * d + x * a + y * b + z * c] };',
    'if (!light.length && !bikeShare && !runClub && !jefferson && !kit?.knockable.size && !cones.length && !stallItems.length && !streetWalkers) return;',
    'const docked = bikeShare ? bikeShare.near(car, CAR.halfLength + 3 + BIKE_ROW_M) : NO_ONE, along = new Set(docked);',
    'for (const item of [...light, ...docked, ...(runClub ? runClub.items : []), ...(kit ? kit.items : []), ...sets, ...stallItems, ...(jefferson ? jefferson.stands : [])]) {',
    'if (!key || (!along.has(item) && (Math.abs(item.x - car.x) > CAR.halfLength + 3 || Math.abs(item.z - car.z) > CAR.halfLength + 3))) continue;',
    'if (along.has(item)) knockRest.set(key, bikeShare.rest(key));',
    'const { at, turn } = knockDrawn(pose, knockYaw.get(key) ?? 0, knockRest.get(key));',
    'flung.clear();', 'knockRest.clear();',
    'bikeShare = !harness && walkersMade?.bikeModels ? createBikeShare(walkersMade.docks, walkersMade.bikeModels) : null;',
    'streetWalkers?.frame(car);', 'if (streetWalkers) bikeShare?.frame(car);',
  ], 'core/drive-core.mjs');
  // -- the pack: the far model's meshes, its row's and its bikes', each held under its key, a bike's triangles the nearest bike's
  inOrder(capture, ['export const BIKE_SHARE_MESH = /^bike-share\\/bike-share-(.+)\\/Scene\\/(bike-station-\\d+)\\/\\2_(base|bikes)_lod1\\/\\2_\\3_lod1_\\d+$/;',
    'export function holdBikeShare(objects, geo, models = bikeStationModels()) {', "if (part === 'base') { o.triangleProps.fill(thing('bike-share/' + id, 'bike-dock-row', [m[12], m[13], m[14]])); continue; }",
    "for (const F of holdBikeShare(objects, geo)) furnished.set('bikeShare|' + F.id, F);",
    "bikeShare: of('bikeShare').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw), triangles: F.triangles })),",
    "['/waterfront/bike-share-layer.js', 'export const BIKE_SHARE_LOD1_M = 45;', 'export const BIKE_SHARE_LOD1_M = 0;'],"], 'capture-scenery.mjs');
  assert.deepEqual(missed, [], 'lines of the game or of the port that have moved');
});

test('the café patios\' sets are still the knocks\' things as patio-layer.js offers and draws them, and the core and the pack take them so', () => {
  const layer = read('waterfront/patio-layer.js'), main = read('waterfront/main.js');
  const walkers = read('visionos/core/walkers.mjs'), core = read('visionos/core/drive-core.mjs'), capture = read('visionos/tools/capture-scenery.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 140)}`);
      else from = at + 1;
    }
  };
  // -- the layer: its batches' names, a group's pieces found only for the kinds that come apart, its source offering each placed
  // set whole (a group piece by piece once found), and a struck set's instance drawn at knockedMatrix
  const NEAR = [
    'near(point, reach) {', 'const out = [];', 'for (const p of plan) {', 'const y = placed.get(p.key);',
    'if (y === undefined || y === false || Math.abs(p.x - point.x) > reach + 3.5 || Math.abs(p.z - point.z) > reach + 3.5) continue;',
  ];
  inOrder(layer, [
    "group.name = 'patio';", "mesh.name = 'patio-' + (far ? 'lod1-' : '') + i;",
    "if (!knocks || !/^group-/.test(kind) || kind === 'group-parklet-umbrellas') return;",
    'knocks?.add({', ...NEAR, 'const parts = pieces.get(p.kind);',
    'if (!parts) out.push({ key: p.key, kind: p.kind, x: p.x, z: p.z, y, yaw: p.yaw });',
    "else parts.forEach((piece, i) => out.push({ key: p.key + '#' + i, kind: p.kind, ...home(p, y, piece), size: piece.size, kg: piece.kg }));",
    'const knocked = knocks?.pose(item.key);', 'rotation.setFromAxisAngle(up, item.yaw);',
    'target.setMatrixAt(n, knocked ? knockedMatrix(knocked, knockPose) : matrix.compose(at.set(item.x, item.y, item.z), rotation, one));',
  ], 'patio-layer.js');
  // (main.js: the layer made after the street furniture kit, before the roadside and its cones)
  inOrder(main, ['const streetFurniture = createStreetFurniture(scene,{knocks,',
    "const patio = params.get('patio') === '0' ? null : createPatioLayer(scene, { knocks,",
    'createRoadside(scene, route, world, curbs, roads, streetJson, knocks,'], 'main.js');
  // -- the core's: the same offer over its own placing, a source after the kit's and before the cones', its sets in the flung loop
  inOrder(walkers, ['export function createPatios(plan = [], { sidewalk, blocked, moving, changes } = {}) {', ...NEAR,
    'out.push({ key: p.key, kind: p.kind, x: p.x, z: p.z, y, yaw: p.yaw });'], 'core/walkers.mjs');
  const kitAt = core.indexOf('const kit = harness ? null :'), patioAt = core.indexOf('if (!harness) knocks.add({ near: (point, reach) => (streetWalkers ? streetWalkers.patios.near(point, reach) : []) });');
  assert.ok(kitAt > 0 && patioAt > kitAt && patioAt < core.indexOf('if (cones.length) knocks.add({'), 'the patios\' source after the kit\'s, before the cones\'');
  inOrder(core, [
    'if (!light.length && !bikeShare && !runClub && !jefferson && !kit?.knockable.size && !cones.length && !stallItems.length && !streetWalkers) return;',
    'const sets = streetWalkers ? streetWalkers.patios.near(car, CAR.halfLength + 3) : NO_ONE;',
    'for (const item of [...light, ...docked, ...(runClub ? runClub.items : []), ...(kit ? kit.items : []), ...sets, ...stallItems, ...(jefferson ? jefferson.stands : [])]) {',
    'knockYaw.set(key, item.knock ? -item.heading : item.yaw ?? 0);',
  ], 'core/drive-core.mjs');
  // -- the pack: the layer's far batches' instances, each held under the plan's key of the set it stands as
  inOrder(capture, ["import { PATIO_PLAN } from '../../waterfront/patio-plan.mjs';",
    'export const PATIO_MESH = /^patio\\/patio-(lod1-)?\\d+$/;',
    "export function holdPatios(objects, { corridor = null, plan = JSON.parse(readFileSync(PATIO_PLAN, 'utf8')) } = {}) {",
    'const p = plan.find((q) => Math.abs(q.x - m[12]) < 0.02 && Math.abs(q.z - m[14]) < 0.02);',
    "if (/^group-/.test(p.kind) && p.kind !== 'group-parklet-umbrellas') throw new Error(",
    "if (!F) held.set(p.key, F = { id: p.key, foot: [m[12], m[13], m[14]], furnishing: 'patio', kind: p.kind, yaw: Math.atan2(m[8], m[0]), drawn: true, slot: 0, triangles: 0 });",
    "for (const F of holdPatios(objects, { corridor })) furnished.set('patio|' + F.id, F);",
    "patio: of('patio').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw), triangles: F.triangles })),",
    "['/waterfront/patio-placements.mjs', 'export const PATIO_LOD_M = 45;', 'export const PATIO_LOD_M = 0;'],"], 'capture-scenery.mjs');
  assert.deepEqual(missed, [], 'lines of the game or of the port that have moved');
});

test('the end of a race is still finish/\'s: the place, its money, its cue and the car easing off after the line, and the core and the app take them so', () => {
  const finish = read('waterfront/finish/index.js'), look = read('waterfront/finish/look.mjs'), main = read('waterfront/main.js'), raceView = read('waterfront/race/index.js');
  const core = read('visionos/core/drive-core.mjs'), session = read('visionos/core/race-session.mjs'), sounds = read('visionos/tools/capture-finish-sounds.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 140)}`);
      else from = at + 1;
    }
  };
  // -- the game's: a race of the player's own at its 'finish', heard by finish/, shown with its money, its score and the ease
  inOrder(raceView, [
    "emitGameEvent('race', { course: course.id, rematch: rematch?.rival ?? null, won, how: e.how, position, field: finalOrder.length, seconds: e.seconds, opening: Boolean(state.openingRun) });",
    'fieldResult = { order: finalOrder, cars: new Map(fieldCars().map((c) => [c.key, c])), rows: new Map(standingRows().map((r) => [r.key, r])), position, purse, course: course.name, reward: settled.rewardCents, how: e.how,',
    'level: settled.prizeCents === undefined ? 0 : levelNow(), prize: settled.prizeCents ?? null,',
  ], 'race/index.js');
  inOrder(finish, [
    'const sound = createSound(ctx, { car: () => null }), still = globalThis.matchMedia?.(\'(prefers-reduced-motion: reduce)\');',
    'const left = k % 2 === 0, x0 = left ? -20 : w + 20, y0 = h * (0.62 + 0.2 * Math.random()), reach = w * (0.12 + 0.62 * Math.random()), x1 = left ? reach : w - reach, y1 = h * (0.02 + 0.4 * Math.random());',
    "const drift = (Math.random() - 0.5) * w * 0.12, turn = (Math.random() < 0.5 ? -1 : 1) * (400 + 700 * Math.random()), flat = 'rotate3d(1,.4,0,';",
    "const piece = el('i', { style: 'background:' + look.colors[k % look.colors.length] });",
    "{ transform: `translate(${x0}px,${y0}px) rotate(0) ${flat}0deg)`, easing: 'cubic-bezier(.1,.7,.4,1)' },",
    "{ transform: `translate(${x1}px,${y1}px) rotate(${turn * 0.4}deg) ${flat}${turn * 0.5}deg)`, offset: 0.3, easing: 'cubic-bezier(.4,0,.8,.6)' },",
    '{ transform: `translate(${x1 + drift}px,${h + 30}px) rotate(${turn}deg) ${flat}${turn * 1.6}deg)` },',
    "], { duration: (SHOW_S - 0.35) * 1000 * (0.75 + 0.25 * Math.random()), delay: 220 * Math.random(), fill: 'both' });",
    'const r = ctx.race?.info?.().field?.result, look = finishLook(e.position, { small: Boolean(ctx.touchScreen?.matches) });',
    'const cents = (r?.reward ?? 0) + (r?.purse ?? 0) + Math.max(0, r?.prize ?? 0);',
    'sound.play(look.score);',
    'if (!still?.matches) {',
    "place.animate([{ transform: 'scale(2.6)', opacity: 0 }, { transform: 'scale(.92)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 340, easing: 'ease-out' });",
    "pay.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 420, fill: 'both', easing: 'ease-out' });",
    'confetti(look);',
    "layer.animate([{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: SHOW_S * 1000, fill: 'none' });",
    'ctx.act?.easeOff?.();',
    "ctx.on((e) => { if (celebrates(e)) due = e; }, 'race');",
  ], 'finish/index.js');
  // (one voice at a time: the race's own line and the notes wait until the place has gone)
  inOrder(finish, ['body.finish-show :is(#race-count.banner,#sticky-finish-note,#sticky-toast,#race-caption,#gigs-tracker,#hud-notes,#act-prompt){visibility:hidden}'], 'finish/index.js');
  inOrder(look, ['export const SHOW_S = 3.2;', 'export const EASE_S = 6;',
    "if (Math.abs(input.throttle ?? 0) > 0.05 || Math.abs(input.steer ?? 0) > 0.05 || (input.brake ?? 0) > 0.05 || input.boost) return input;",
    'return speed > 1.5 ? { ...input, throttle: -0.75, steer: bend } : input;'], 'finish/look.mjs');
  inOrder(main, [
    "import { EASE_S, easeOff, followStreet } from './finish/look.mjs';",
    'let easeUntil = 0;', 'function afterFinish(input) {',
    'if (simTick >= easeUntil || (touchDriving && touch.active) || walking.player || riding) return input;',
    'const eased = easeOff(input, car.speed, followStreet(car, traffic.wayAt));',
    'if (eased === input) easeUntil = 0; // (the player drives, or it stands)',
    'const manual = scripted?.input ?? afterFinish(manualInput(pad));',
    'race.tick({ car, horn: horn && !hornHeld && !(padHonk && race.resultUp()), blocked: raceBlocked(), dt: DT, throttle: manual.throttle,',
    'simTick++;',
    'easeOff: () => { easeUntil = simTick + EASE_S * 60; },',
  ], 'main.js');
  // -- the core's: the field result's how and prize kept, the show after the tick, the ease over the player's own input
  inOrder(session, ['reward: settled.rewardCents ?? 0, purse: settled.purseCents ?? 0, how: e.how, prize: settled.prizeCents ?? null };'], 'core/race-session.mjs');
  inOrder(core, [
    "import { SHOW_S, EASE_S, easeOff, followStreet, finishLook, payLine, celebrates } from '../../waterfront/finish/look.mjs';",
    'const r = race.finishResult();', 'const e = { position: r.place, how: r.how };', 'if (!celebrates(e)) return;',
    'const look = finishLook(e.position);',
    'const cents = (r.reward ?? 0) + (r.purse ?? 0) + Math.max(0, r.prize ?? 0);',
    "events.push({ type: 'finish-show', place: e.position, number: look.number, suffix: look.suffix, color: look.color, colors: [...look.colors],",
    'pieces: look.pieces, rank: look.rank, score: look.score.id, pay: payLine(cents), seconds: SHOW_S });',
    'easeUntil = tick + EASE_S * 60;',
    'function afterFinish(input) {', 'if (tick >= easeUntil) return input;',
    'const eased = easeOff(input, car.speed, followStreet(car, traffic ? traffic.wayAt : NO_WAY));',
    'if (eased === input) easeUntil = 0; // (the player drives, or it stands)',
    'if (!driver && !harness && raw) raw = afterFinish(raw);',
    'if (race) race.before(car, clamp(finite(raw?.throttle), 0, 1), auto);',
    'tick++;',
    'if (!harness) stepFinishShow();',
    'const end = guide ? race?.openingEnd() : null;',
  ], 'core/drive-core.mjs');
  // -- the cues: rendered by the game's own player, the line that plays them
  inOrder(sounds, ["export const PLAY_LINE = 'sound.play(look.score);';", "const sound = lib.createSound({ audio: () => ({ context: view, output: ctx.destination, audible: () => true }) }, { car: () => null });"], 'capture-finish-sounds.mjs');
  assert.deepEqual(missed, [], 'lines of the game or of the port that have moved');
});

test('the getaway after the opening race is still sticky\'s, race-end/\'s and missions/\'s: the list, its count, the start where the car is, the hunt\'s hands and the run card, and the core takes them so', () => {
  const sticky = read('waterfront/sticky/index.js'), missions = read('waterfront/missions/index.js'), main = read('waterfront/main.js'), env = read('waterfront/street-events/env.js');
  const sound = read('waterfront/street-events/sound.js'), actors = read('waterfront/street-events/actors/index.js'), chase = read('waterfront/missions/chase/index.js'), view = read('waterfront/race-end/view.js');
  const core = read('visionos/core/drive-core.mjs'), glue = read('visionos/core/getaway.mjs'), build = read('visionos/tools/build-core.mjs'), hud = read('waterfront/missions/hud.js');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 140)}`);
      else from = at + 1;
    }
  };
  // -- the game's: sticky's list after the opening race, its start of the getaway and its card
  inOrder(sticky, ['const AFTER_OPENING_S = 10;', "const startId = () => opening.at?.id ?? opening.at ?? 'ferry';",
    "await new Promise((done) => setTimeout(done, SHOW_S * 1000)); // (the place has the screen first: finish/)",
    'if (wentOn(get().fare, race.info().phase)) { run = runOff(run); send().catch(() => {}); return; }',
    'const booked = Boolean(plan.book) && act.startParkRide({ at: plan.book });',
    'crissyRow = plan.row;',
    'const raced = { place, of, seconds, cents: (r.reward ?? 0) + (r.purse ?? 0) };',
    'const chooser = !booked && globalThis.__fogRaceEnd;',
    "const wantSecond = !booked && run.phase === 'race' && secondWanted(globalThis.__fogMissions);",
    'if (chooser) offerAfterOpening(chooser, { raced, wantSecond });',
    'function offerAfterOpening(chooser, { raced, wantSecond }) {',
    "const choices = endOffer({ race, missions: globalThis.__fogMissions, playground: globalThis.__fogPlayground, car: get().car, next: next?.id ?? null,",
    "not: wantSecond ? [SECOND.id] : [], leave: (id) => { if (id !== 'again') run = runOff(run); },",
    // (since Jan 1 the calm ride's row under the getaway's, issue 911, and its finish note taken away)
    'first: [',
    "...(wantSecond ? [{ id: 'getaway', label: 'Getaway', note: 'Right here', run: () => { run = startSecond() ? raceDone(run, raced, runT, 'mission') : runOff(run); } }] : []),",
    "...(crissyRow ? [{ id: 'crissy', label: 'Passenger at Crissy Field', note: 'A calm ride to Fort Point · the Presidio',",
    "run: () => { run = act.startParkRide?.({ at: 'crissy' }) ? raceDone(run, raced, runT, 'fare') : runOff(run); finishNote?.remove(); finishNote = null; } }] : []),",
    'again: () => { run = createRun(); startOpening(false, true); act.closeMenu?.(); } });',
    "const offered = chooser.offer({ key: 'opening:' + ++afterOpenings, choices, pick: wantSecond ? 'getaway' : 'next', ridePick: next ? 'next' : null, stays: !wantSecond,",
    "autoS: wantSecond ? AFTER_OPENING_S : null, drive: () => { run = runOff(run); }, gone: () => { if (run.phase === 'race') run = runOff(run); },",
    "stale: () => race.info().phase !== 'idle' || missionLive(globalThis.__fogMissions) || ['count', 'run'].includes(globalThis.__fogPlayground?.phase?.()) });",
    'if (!offered) run = runOff(run);',
    'function startSecond(retry = false) {', 'run = secondDone(run, e);', "if (run !== before && run.phase === 'done') showRunCard();", 'return playSecond(missions, retry);',
    "if (ferry && onOpening && raceInfo?.openingRun && info.phase === 'racing' && run.phase !== 'race') {", 'beginRun();',
    'function beginRun() {', 'run = startRun(runT);',
    'function showRunCard() {', 'const done = run, r = done.result;',
    'const second = done.mission ?? null, { record, improved } = saveRun(storage, r, second ? bestKey(startId()) : undefined);',
    "const retry = second && !second.won ? el('button', { className: 'go', textContent: 'Try again' }) : null;",
    "if (retry) retry.onclick = () => { clearCard(); run = startSecond(true) ? { ...done, phase: 'mission' } : createRun(); };",
    "const again = el('button', { className: mission || retry ? 'plain' : 'go', textContent: 'Race again' }), free = el('button', { className: 'plain', textContent: 'Keep driving' });",
    'free.onclick = () => { clearCard(); run = createRun(); };',
    'fill(null);',
    "el('h2', {}, retry ? 'Caught' : runClock(r.seconds), el('span', { className: 'best', textContent: improved ? 'New best' : '' })),",
    "...(r.next ? [el('p', { className: 'next-star', textContent: r.next })] : []),",
  ], 'sticky/index.js');
  inOrder(view, ['pad({ left = false, right = false, up = false, down = false, a = false, b = false } = {}) {', 'if (!choice.up()) return false;',
    'const autoS = riding() ? END.rideS : spec?.autoS ?? null;', 'if (left || up) choice.move(-1, autoS); else if (right || down) choice.move(1, autoS);',
    'if (a) run(choice.take());', "else if (b) { choice.take('drive'); run('drive'); }",
    'if (away() || spec?.stale?.()) { api.close(); return; }',
    'if (spec?.stays && !riding() && at && from) {', 'on = drivenOn(on, { meters: drivenWay(on, from, at), gas: at.gas, dt }); from = at;',
    'const id = choice.step(dt, { hold: hold() });'], 'race-end/view.js');
  // -- missions/index.js: where the getaway begins, its frame and its hands
  inOrder(missions, ['const HERE_M = 14, NEAR_M = 260;', 'const ROLL_V = 9;',
    'cast: { people(list) { cast.owner = me; cast.people = list ?? []; }, rider(who) { cast.owner = me; cast.rider = who ?? null; }, door: () => ctx.act.door?.() ?? null, ready: () => ctx.act.riderReady?.(cast.rider?.id) !== false } }),',
    'chase: ({ street: own, ...options }, env) => createChase(own ? { ...env, ...own } : env, options),',
    "const speaker = createSpeaker((voice, text, after) => ctx.audio?.()?.voiceLine?.(voice, text, { gain: 0.85, after }) === true, host,",
    'if (out.cents) {', 'hands.pay.add(out.cents);', "if (from === 'loop') hands.pay.settle(); else hands.pay.bank(); // (the loop's own card says what it paid)",
    'if (atWheel && (here || (far < HERE_M && !more.retry))) { letGo(loop); return start(place, { from, ...more, pose: poseOf(g.car), rolling: here && Math.abs(g.car.speed) > ROLL_V }); }',
    'if (atWheel && far < NEAR_M) { letGo(loop); if (ctx.act.place(at)) return start(place, { from, ...more, pose: at }); }',
    'return place ? begin(place, { from: from ?? was.from, pose: poseOf(was.pose), stage: was.stage, retry: true }) : false;',
    'hands.frame(f); speaker.step(f.dt);',
    'if (!last || Math.hypot(now.x - last.x, now.z - last.z) > 25 + Math.abs(now.speed) * f.ticks * (1.5 / 60)) last = { ...now };',
    "if (run.live() && (hands.online() || s.racing || s.run || s.intro || (g.mode !== 'driver' && !s.menu) || pg()?.hopping?.())) run.close('race');",
    'run.step(f.ticks, last, now, g.walking ?? null, g);', 'run.draw(f.dt, now);',
    "for (const fn of after) { let done = true; try { done = fn(f.dt); } catch (error) { console.warn('[missions] after', error); } if (done) after.delete(fn); }",
    'last = { x: now.x, y: now.y, z: now.z, heading: now.heading, speed: now.speed, lateral: now.lateral, grounded: now.grounded };',
    'if (retry && run.again()?.id === id) return again(from);', 'const n = spot === null ? nearestSpot(row, at).spot : spot;', "return begin(placeOf(row, n), { from, here: from === 'loop' });",
  ], 'missions/index.js');
  inOrder(main, [
    "const guestDoor = { get mode() { return promenade?.state.doorMove ? 'door-in' : 'board'; }, get seconds() { return promenade?.state.doorMove ? DOOR_IN.duration : BOARD.duration; } };",
    'missions()?.holds?.() || stillFor(manual) ? {throttle:0,steer:manual.steer,brake:1,actions:0}',
    'const guest = riding ? null : missions()?.rider?.() ?? null, doorNow = guest?.in > 0 && guest.in < 1 ? doorFor(guestDoor.mode, guest.in * guestDoor.seconds) : door.fraction;',
    'if (guest) cab.boarding.update(dt, { id: guest.id, mode: guest.in > 0 && guest.in < 1 ? guestDoor.mode : null, t: guest.in * guestDoor.seconds, groundY: rendered.car.y });',
    "door: () => curbsideDoorPoint(car, promenade?.state.doorMove?.stance ?? BOARD.stance), riderReady: id => cab.boarding.ready(id),",
    "drag(most, dv, wobble = 0, shake = 0) { if (mode !== 'driver' || walking.player || riding?.tram) return false; car = { ...car, speed: car.speed > most ? Math.max(most, car.speed - dv) : car.speed, yawRate: (car.yawRate ?? 0) + (car.grounded ? wobble : 0) }; if (shake) chase.jolt = Math.max(chase.jolt ?? 0, shake); return true; },",
  ], 'main.js');
  inOrder(main, ["away: () => mode !== 'driver' || Boolean(walking.player) || Boolean(fareTarget(fare)) || lettingRiderOut() || globalThis.__fogPlayground?.mapOpen?.() === true,"], 'main.js (the list goes off the wheel)');
  // -- missions/hud.js: the words in the middle
  inOrder(hud, ["function say(text, seconds = 1.2, color = '#fff', end = false) {", "go(word) { card.hidden = true; box.hidden = false; say(word ?? 'GO!', 0.9, row?.color); },",
    'goal(text, loud) { write(goal, text); if (!card.hidden) write(order, text); if (loud) say(text, 1.6); },', 'flash: (text, seconds, color) => say(text, seconds, color),',
    "over(out) { say(out.title, 1.5, out.won ? '#8df0b0' : '#ff8a7a', true);"], 'missions/hud.js');
  inOrder(env, ['if (clock - askedAt > 0.4) { asked.clear(); askedAt = clock; }', 'const i = Math.round(x / 6), j = Math.round(z / 6), key = (i + 2e4) * 4e4 + j + 2e4;',
    'if (!list) asked.set(key, list = ctx.people?.({ x: i * 6, z: j * 6 }) ?? []);', 'blocked: (x, z, r) => circleBlocked(world, x, z, r), hides,'], 'street-events/env.js');
  inOrder(sound, ['const MOST = 10;', 'play(score, point = null, { after = 0, gain = 1 } = {}) {', 'if (voices.info().live >= MOST) return;',
    'const c = car(), near = point && c ? carry(Math.hypot(point.x - c.x, point.z - c.z)) : 1;', 'if (near * gain < 0.04) return;'], 'street-events/sound.js');
  inOrder(actors, ['const SIZES = Object.freeze({ boxes: 320, coins: 64, robots: 64, pins: 20, hands: 14, unicorn: 2, balls: 8, spots: 8, heap: 1, chute: 1, flames: 24, pipes: 1, drones: 6, cards: 48, puffs: 64, streaks: 56 });'], 'street-events/actors/index.js');
  inOrder(chase, ["const MODELS = Object.freeze(['utility-suv', 'bay-crossover', 'cargo-van', 'service-van', 'surf-wagon']), PAINT = '#0a0b0d';",
    'const bars = actors.boxes.take((rules.total ?? 4) * 3);'], 'missions/chase/index.js');
  // -- the core's: the glue's numbers, its frame and its hands, the tick's hooks
  inOrder(glue, ['export const ROLL_V = 9;', 'export const AFTER_OPENING_S = 10;', 'export const SOUNDS_MOST = 10;',
    'export const POOL_SIZES = Object.freeze({ boxes: 320, streaks: 56, puffs: 64 });', "export const OPENING_START = 'ferry';",
    "export const RUN_CARD = Object.freeze({ caught: 'Caught', newBest: 'New best', retry: 'Try again', again: 'Race again', free: 'Keep driving' });",
    'if (sounding.length >= SOUNDS_MOST) return;', 'const near = point && car ? carry(Math.hypot(point.x - car.x, point.z - car.z)) : 1;', 'if (near * gain < 0.04) return;',
    'if (clock - askedAt > 0.4) { asked.clear(); askedAt = clock; }', 'const i = Math.round(x / 6), j = Math.round(z / 6), key = (i + 2e4) * 4e4 + j + 2e4;',
    'blocked: (x, z, r) => circleBlocked(world, x, z, r), hides: (ax, az, bx, bz) => segmentBlocked(world, ax, az, bx, bz),',
    "const say = (text, seconds = 1.2, color = '#fff', end = false) => { events.push({ type: 'mission-flash', text: String(text ?? ''), seconds, color, end }); };",
    "go(word) { shown.go = word; events.push({ type: 'mission-go', word }); say(word ?? 'GO!', 0.9, dressed?.color); },",
    'goal(text, loud) { shown.goal = text; if (loud) say(text, 1.6); },', 'flash: (text, seconds, color) => say(text, seconds, color),',
    "over(out) { say(out.title, 1.5, out.won ? '#8df0b0' : '#ff8a7a', true);",
    'chase: ({ street: own, ...options }, e) => createChase(own ? { ...e, ...own } : e, options),',
    'const was = retry ? run.again() : null;', 'if (!host.place?.(at)) return false;',
    "return run.begin(GETAWAY_ROW, was.spot, { pose: at, from: was.from ?? 'loop', stage: was.stage, retry: true });",
    "return run.begin(GETAWAY_ROW, nearestSpot(GETAWAY_ROW, car).spot, { pose: { x: car.x, z: car.z, heading: car.heading }, from: 'loop', rolling: Math.abs(car.speed) > ROLL_V });",
    'const { record, improved } = saveRun(host.storage, r, second ? bestKey(OPENING_START) : undefined);',
    "if (id === 'retry') { loop = startSecond(true) ? { ...done, phase: 'mission' } : createLoopRun(); return true; }",
    "const wantSecond = loop.phase === 'race' && secondWanted(null);",
    "not: wantSecond ? [SECOND.id] : [], leave: (id) => { if (id !== 'again') loop = runOff(loop); },",
    'first: [',
    "...(wantSecond ? [{ id: 'getaway', label: 'Getaway', note: 'Right here', run: () => { loop = startSecond() ? raceDone(loop, raced, runT, 'mission') : runOff(loop); } }] : []),",
    "...(crissyRow ? [{ id: 'crissy', label: 'Passenger at Crissy Field', note: 'A calm ride to Fort Point · the Presidio',",
    "run: () => { loop = host.startParkRide?.({ at: 'crissy' }) ? raceDone(loop, raced, runT, 'fare') : runOff(loop); events.push({ type: 'park-off' }); } }] : []),",
    "const s = { key: 'opening:' + ++afterOpenings, choices, pick: wantSecond ? SECOND.id : 'next', autoS: wantSecond ? AFTER_OPENING_S : null, stays: !wantSecond,",
    'on = drivenOn(on, { meters: drivenWay(on, from, at), gas, dt }); from = at;',
    'if (!last || Math.hypot(now.x - last.x, now.z - last.z) > 25 + Math.abs(now.speed) * (1.5 / 60)) last = now;',
    "if (run.live() && (g.racing || !g.driver)) run.close('race');", 'run.step(1, last, now, null, null);', 'run.draw(DT, now);',
    'listFrame(DT, g.gas ?? 0, g.racing || !g.driver || run.live() !== null || host.stale?.() === true);',
    'last = now;',
    'const autoS = spec?.autoS ?? null;', 'if (left || up) choice.move(-1, autoS); else if (right || down) choice.move(1, autoS);',
    'if (a) take(choice.take());', "else if (b) { choice.take('drive'); take('drive'); }",
  ], 'core/getaway.mjs');
  inOrder(core, [
    "door: () => curbsideDoorPoint(car, boarding?.move?.stance ?? BOARD.stance),",
    'car = { ...car, speed: car.speed > most ? Math.max(most, car.speed - dv) : car.speed, yawRate: (car.yawRate ?? 0) + (car.grounded ? wobble : 0) };',
    "if (race || shift?.target()) { getaway?.raceLeft(); return; }",
    'getaway?.afterLine({ place: r.place, of: r.of, seconds: r.seconds, cents: (r.reward ?? 0) + (r.purse ?? 0) }, { booked, crissyRow: plan.row });',
    "if (race?.openingRun() && race.racing() && getaway.loop().phase !== 'race') { getaway.raceStarted(); openingId = race.course.id; }",
    'if (getaway?.holds()) input = { throttle: 0, steer: input.steer, brake: 1, actions: 0 };',
    "const mode = boarding?.move ? 'door-in' : 'board', seconds = boarding?.move ? DOOR_IN.duration : BOARD.duration, getting = guest.in > 0 && guest.in < 1;",
    'guestDoor = getting ? doorFor(mode, guest.in * seconds) : 0;',
  ], 'drive-core.mjs');
  inOrder(core, ['if (finishAt >= 0 && tick >= finishAt) noteFinish();', 'stepGetaway(input.throttle);', 'stepRun();'], 'drive-core.mjs (the getaway after sticky\'s line)');
  // (the other missions of the table are not on the drive: the build stands their files in, and the chase's cars get the real three)
  inOrder(build, ["'waterfront/missions/chase/cars.js',", "endsWith('waterfront/missions/table.mjs') && /\\/mission\\.js$/.test(source) && source !== '../getaway/mission.js'"], 'tools/build-core.mjs');
  assert.deepEqual(missed, [], missed.join('\n'));
});

test('the list after a course race is still main.js raceEndFrame\'s over race/index.js afterRace, its result card and timer are race/index.js\'s, and the core takes them so', () => {
  const main = read('waterfront/main.js'), index = read('waterfront/race/index.js'), state = read('waterfront/race/state.mjs'), next = read('waterfront/race/next-course.mjs');
  const session = read('visionos/core/race-session.mjs'), glue = read('visionos/core/getaway.mjs'), core = read('visionos/core/drive-core.mjs'), bridge = read('visionos/core/bridge.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 140)}`);
      else from = at + 1;
    }
  };
  // -- the game's: the list once the result card is up, closed with the card, stale once a race is on again
  inOrder(main, ['function raceEndFrame(dt) {',
    "const after = mode === 'driver' && !walking.player && !missions()?.story.ending() ? race.afterRace?.({ long: raceEnd.riding() }) : null;",
    'if (after && after.key !== raceEndOf) {', 'raceEndOf = after.key;',
    "const again = () => (race.resultUp() ? race.rematch() : after.opening ? (globalThis.__sticky?.startOpening ?? (() => race.restartOpening(car)))() : race.goRace(after.now, car));",
    'raceEnd.offer({ key: after.key, stays: true, drive: () => { if (race.resultUp()) race.stop(car); }, stale: raceEndStale,',
    'choices: endOffer({ race, missions: missions(), playground: globalThis.__fogPlayground, car, now: after.now, next: after.next?.id ?? null, again }) });',
    "const raceEndStale = () => !['idle', 'result'].includes(race.phase?.() ?? 'idle') || race.listOpen() || multiplayer?.racing()"], 'main.js');
  inOrder(index, ["raceVisible = ACTIVE.includes(state.phase) && state.phase !== 'result';",
    "const offered = state.phase === 'offered', result = state.phase === 'result' && !state.openingRun && !wasLeft(state);",
    "setText('race-card-title', fieldResult ? ordinal(fieldResult.position) + ' OF ' + fieldResult.order.length : won ? 'YOU WON' : 'DAX WON');",
    "el('race-card-timer').style.width = Math.max(0, 100 * (1 - state.t / TIMING.result)).toFixed(1) + '%';",
    "show('race-actions', result);",
    "if (next) setText('race-next', 'Next: Level ' + next.level + ' · ' + next.name);",
    "const id = nextAfter({ current, listed, long, fieldNext: state.phase === 'result' ? fieldResult?.next?.id ?? null : null, ladderOf });",
    "if (state.phase !== 'result' || (state.openingRun && !wasLeft(state))) return null;",
    "return { key: 'race:' + state.raceId, now: course?.id ?? null, opening: Boolean(state.openingRun), next: this.followOnCourse(null, options) };",
    "resultUp: () => state.phase === 'result' && !wasLeft(state),"], 'race/index.js');
  inOrder(main, ["$('race-rematch').onclick = () => race.rematch();", "$('race-next').onclick = () => race.nextRace(car);", "$('race-back').onclick = () => race.stop(car);"], 'main.js (the card\'s buttons)');
  inOrder(state, ["if (s.t >= (wasLeft(s) ? TIMING.left : TIMING.result)) { s = { ...to(s, 'idle'), cooldownUntil: s.tick + 60 }; events.push({ type: 'end' }); }"], 'race/state.mjs');
  inOrder(next, ['export function followOnId({ next = null, current = null, ladder = [] } = {}) {', 'if (at < 0) return ladder[0]?.id ?? current ?? null;',
    'return ladder[(at + 1) % ladder.length].id;',
    'export function nextAfter({ current = null, listed = [], long = false, fieldNext = null, ladderOf = (cs) => cs } = {}) {',
    'return (long ? longOnId({ current, longs: listed.filter((c) => c.long) }) : null)',
    '?? followOnId({ next: fieldNext, current, ladder: ladderOf(listed) });'], 'race/next-course.mjs');
  // (the core's followOn asks nextAfter over the drive's courses, with no trainer rider)
  assert.ok(read('visionos/core/drive-core.mjs').includes('const id = nextAfter({ current, listed: menuCourses, long: false, fieldNext: next, ladderOf });'), 'drive-core.mjs followOn');
  // -- the core's: the race's afterRace and card timer, the list over endOffer, offered once and closed with the card, the race left at its end
  inOrder(session, ['phase: () => state.phase,', "afterRace: (next = null) => (state.phase !== 'result' || (state.openingRun && !wasLeft(state)) ? null",
    ": { key: 'race:' + state.raceId, now: course?.id ?? null, opening: Boolean(state.openingRun), next }),",
    "resultUp: () => state.phase === 'result' && !wasLeft(state),",
    "cardLeft: () => (state.phase === 'result' && !state.openingRun && !wasLeft(state) ? Math.max(0, 1 - state.t / TIMING.result) : null),",
    'resultNext: () => outcome?.next?.id ?? null,'], 'race-session.mjs');
  inOrder(glue, ['function offerAfterRace(after) {', "goRace: (id) => { if (id) events.push({ type: 'race-end', go: 'race', id }); return Boolean(id); },",
    'stop: () => host.stopRace?.(),', "const again = () => { if (after.now) events.push({ type: 'race-end', go: 'race', id: after.now }); };",
    'const choices = endOffer({ race, missions: null, playground: listPlayground(), car: at, now: after.now, next: after.next?.id ?? null, again });',
    'const s = { key: after.key, choices, pick: null, autoS: null, stays: true, drive: () => host.stopRace?.() };'], 'getaway.mjs');
  inOrder(core, ['stopRace: () => { if (race?.resultUp()) { race.stop(); leaveCourse(); } },',
    "const after = playerDriving && race ? race.afterRace(followOn(race.course.id, race.phase() === 'result' ? race.resultNext() : null)) : null;",
    'if (after && after.key !== raceEndOf) { raceEndOf = after.key; getaway.afterRace(after); }',
    "getaway.step({ car, gas: clamp(finite(gas), 0, 1), racing: Boolean(race && !['idle', 'result'].includes(race.phase())), driver: playerDriving });",
    "if (race && !race.openingRun() && race.phase() === 'idle' && courseRan === race) leaveCourse();", 'function leaveCourse() {',
    'finished: (race ? race.crossed() && !(getaway && !race.openingRun()) : parkBooked ? !shift?.target() : leftRace ? false : progress.best >= def.finish) ? 1 : 0,'], 'drive-core.mjs');
  inOrder(bridge, ['raceCardLeft: () => core.race?.cardLeft() ?? -1,'], 'bridge.mjs');
  assert.deepEqual(missed, [], missed.join('\n'));
});

test('"Start now" from the list after a race is still offer.mjs\'s over playground/index.js startFromMap and hop.js, and the core takes it so', () => {
  const offer = read('waterfront/race-end/offer.mjs'), index = read('waterfront/playground/index.js'), hopJs = read('waterfront/playground/hop.js');
  const hopMjs = read('waterfront/playground/hop.mjs'), main = read('waterfront/main.js'), starts = read('waterfront/menu-starts/index.js');
  const playground = read('visionos/core/playground.mjs'), glue = read('visionos/core/getaway.mjs'), core = read('visionos/core/drive-core.mjs');
  const exporter = read('visionos/tools/export-scene.mjs');
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 140)}`);
      else from = at + 1;
    }
  };
  // -- the game's: the list's challenges close by and a row picked; the playground's Start now under the hop's picture
  inOrder(offer, ["challenges: (playground?.nearest?.(car.x, car.z, 40) ?? []).map((c) => ({ id: c.id, kind: c.kind, name: c.name, meters: c.d })),",
    ': () => { race.stop(car); playground?.startFromMap?.(id); });'], 'race-end/offer.mjs');
  inOrder(index, ['function letGo(how = {}) {', 'drop(); hush(); closeMap();', 'return ENDED[act.letGo?.(how)] ?? null;',
    'function goTo(at, name, line, done = null, landed = null) {',
    'const move = () => { const there = Boolean(at.heading !== undefined ? act.place(at) : act.travel?.(at.x, at.z)); if (there) landed?.(); return there; };',
    'const went = hop.go({ name, line, done, move });', "if (!went) toast('No clear street there');",
    'function startFromMap(id) {', 'if (hop.on) return false;',
    'return goTo(jumpTarget(c.start, c), c.name, letGo(), (went) => { if (went) begin(id); });',
    'return list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, x: c.start.x, z: c.start.z, d: Math.hypot(c.start.x - x, c.start.z - z), best: bests.get(c.id)?.score ?? null }))',
    '.sort((a, b) => a.d - b.d).slice(0, n);', 'hopping: () => hop.on,'], 'playground/index.js');
  inOrder(hopJs, ["if (was !== 'move') { const built = city.built?.() ?? true; hop = stepHop(hop, dt, { whole: whole(), built, stands: built || (city.stands?.() ?? false) }); }",
    "if (hop.phase === 'move') {", 'if (!job.move()) { end(false); return false; }', 'city.hold?.(true);', 'hop = stepHop(hop, 0);',
    "} else if (hop.phase === 'fade' && was !== 'fade') {", 'city.hold?.(false); // (the car goes as the picture does)',
    "} else if (hop.phase === 'done' || hop.phase === 'failed') end(hop.phase === 'done');"], 'playground/hop.js');
  inOrder(hopJs, ['#pg-hop{position:fixed;inset:0;z-index:39;', 'background:#0d1217 center/cover no-repeat;color:#f8f1df;'], 'playground/hop.js (its look, export-scene.mjs hopCover)');
  inOrder(hopMjs, ['export const HOP = Object.freeze({ least: 0.7, enough: 1.8, most: 12, rest: 40, fade: 0.35 });',
    "if (hop.phase === 'load') return (built && t >= HOP.least) || (stands && t >= HOP.enough) || t >= HOP.most ? next('fade') : { ...hop, t };",
    "if (hop.phase === 'fade') return t >= HOP.fade ? next('done') : { ...hop, t };"], 'playground/hop.mjs');
  inOrder(main, ['hold(on) {', 'hopHeld = on;',
    ': trialHeld || race.brakesHeld() || multiplayer?.held() || hopHeld || curtain.closed || missions()?.holds?.() || stillFor(manual) ? {throttle:0,steer:manual.steer,brake:1,actions:0}',
    'letGo, callOffPickup, city: hopCity, picture: startPicture, closeMenu: () => menu(false),'], 'main.js');
  inOrder(starts, ["wide: new URL('./poster.webp', import.meta.url).href,", 'const POSTERS = {',
    'src = (POSTERS[startPick?.race] ?? POSTER)[posterSize(Math.min(screen?.width ?? 0, screen?.height ?? 0))];', 'startPicture = src;'], 'menu-starts/index.js');
  // -- the core's: the playground's nearest and Start now under its hop, the brakes held, both lists over them, the race left at the pick
  inOrder(playground, ["if (was !== 'move') hop.s = stepHop(hop.s, dt, { whole: true, built: true, stands: true });",
    'if (!hopMove(hop.at)) { hopEnd(false); return false; }', 'hop.s = stepHop(hop.s, 0);',
    "} else if (hop.s.phase === 'done' || hop.s.phase === 'failed') { hopEnd(hop.s.phase === 'done'); return true; }",
    'const hopMove = (at) => Boolean(at.heading !== undefined ? host.place(at) : host.travel?.(at.x, at.z));',
    'if (!went) toast(PLAYGROUND_WORDS.noStreet);', 'function startFromMap(id) {', 'if (hop || !c) return false;', 'drop(); hush();',
    'return goTo(jumpTarget(c.start, c), c.name, null, (went) => { if (went) begin(id); });',
    'if (hop) hopStep(dt);', "if (phase === 'free' && me && !hop && eligible(g)) {",
    '...(hop ? { hop: { name: hop.name, line: hop.line, phase: hop.s.phase } } : {}),',
    'return list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, x: c.start.x, z: c.start.z, d: Math.hypot(c.start.x - x, c.start.z - z), best: bests.get(c.id)?.score ?? null }))',
    "holds: () => Boolean(hop) && hop.s.phase !== 'fade',"], 'playground.mjs');
  assert.ok(squash(playground).includes("noStreet: 'No clear street there',"), 'playground.mjs: the toast\'s words are index.js\'s');
  inOrder(glue, ['const listPlayground = () => (host.challenges ? { nearest: (x, z, n) => host.challenges(x, z, n), startFromMap: (id) => host.startChallenge?.(id) ?? false } : null);',
    'const choices = endOffer({ race, missions: null, playground: listPlayground(), car: at, next: next?.id ?? null,',
    'const choices = endOffer({ race, missions: null, playground: listPlayground(), car: at, now: after.now, next: after.next?.id ?? null, again });'], 'getaway.mjs');
  inOrder(core, ['challenges: playground ? (x, z, n) => playground.nearest(x, z, n) : null,', 'startChallenge: (id) => Boolean(playground?.startFromMap(id)),',
    'stopRace: () => { if (race?.resultUp()) { race.stop(); leaveCourse(); } },',
    'if (getaway?.holds()) input = { throttle: 0, steer: input.steer, brake: 1, actions: 0 };',
    'if (playground?.holds()) input = { throttle: 0, steer: input.steer, brake: 1, actions: 0 };'], 'drive-core.mjs');
  inOrder(exporter, ['export function hopCover() {', "const source = 'waterfront/menu-starts/poster.webp'", 'const hop = playground ? hopCover() : null;',
    '...(hop ? { hop: hop.view } : {}),'], 'export-scene.mjs');
  assert.deepEqual(missed, [], missed.join('\n'));
});

test('the Crissy Field ramp trucks still meet the car as stunts/course.mjs, stunts/trucks.js and main.js have them', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const main = read('waterfront/main.js'), trucks = read('waterfront/stunts/trucks.js'), course = read('waterfront/stunts/course.mjs');
  const core = read('visionos/core/drive-core.mjs');
  // -- main.js: made once on the road's ground; the chassis after nearbyObjects (past its level filter), inside race.filter;
  // the deck as the car step's ride surface where the highway's deck is not
  inOrder(main, ["import { createStuntCourse, SITES as stuntSites } from './stunts/course.mjs';", "import { attachRampTrucks } from './stunts/trucks.js';",
    'const ground = (x, z) => roadGround(world, x, z);', 'const stunts = createStuntCourse(ground);', 'const rampTrucks = attachRampTrucks(scene, stunts);',
    'knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person), ...beachCarBarrier(car), ...parkedTaxi, ...rampTrucks.obstacles(car)]))',
    'rideSurface: deck?.rideSurface ?? rampTrucks.rideSurface(car) }));'], 'main.js');
  // -- trucks.js: the contact is the course module's rampContact, as it is
  inOrder(trucks, ["import { rampContact } from './course.mjs';", 'const contact = rampContact(course);',
    'rideSurface: (car) => contact.rideSurface(car),', 'obstacles: (car) => contact.obstacles(car),'], 'stunts/trucks.js');
  inOrder(course, ['export function createStuntCourse(ground) {', 'export function rampContact(course) {',
    'return truck ? (base, x, z, heading, feet) => course.surface(truck, base, x, z, heading, feet) : undefined;',
    'obstacles(car) { return course.obstacles(course.near(car), car); },'], 'stunts/course.mjs');
  // -- the core: the same course on the slice's ground; the chassis after the level filter and before race.filter; the deck to the step
  inOrder(core, ["import { createStuntCourse, rampContact } from '../../waterfront/stunts/course.mjs';",
    'const ground = (x, z) => roadGround(world, x, z);', 'const stunts = harness ? null : createStuntCourse(ground);',
    'const ramps = stunts ? rampContact(stunts) : null;',
    'if (level) obstacles = obstacles.filter((o) => beach.includes(o) || level(o));', 'if (ramps) obstacles.push(...ramps.obstacles(car));',
    'if (race) obstacles = [...race.filter(obstacles), ...race.obstacles(car)];',
    'const result = stepCarBody({ world, car, input, obstacles, contacts, suspension, limits, roadFeel, tireHeight: tyre, dt: DT, player: !harness,',
    'rideSurface: ramps?.rideSurface(car) });'], 'drive-core.mjs');
});

test('a Marina trail or bike lane cyclist the cab touches is still thrown off and drawn as view.js, bikes.js, crowd.mjs and main.js have it (core/trail-life.mjs and core/trail-falls.mjs mirror them)', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const view = read('waterfront/marina-trail/view.js'), bikes = read('waterfront/marina-trail/bikes.js'), main = read('waterfront/main.js');
  const crowd = read('waterfront/promenade/crowd.mjs'), tumble = read('waterfront/promenade/tumble.mjs');
  const life = read('visionos/core/trail-life.mjs'), falls = read('visionos/core/trail-falls.mjs'), core = read('visionos/core/drive-core.mjs');
  // -- main.js: the drawn cyclists among the crowd's other people, before the trail's own update
  inOrder(main, ['promenade.state.others = runClub.people().concat(trailLife.cyclists(), parkLifeCode?.parkFolks() ?? [], crowdFolks(), race?.fans?.() ?? []);',
    'trailLife.update(dt,car,camera.position,promenade?.state.people ?? []);'], 'main.js');
  inOrder(core, ['crowd.others = (runClub ? runClub.people() : NO_ONE).concat(trailLife ? trailLife.cyclists() : NO_ONE, parkLife?.folks() ?? NO_ONE, ...placeCrowds.map((c) => c.folks()));',
    'stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);',
    'trailLife?.step(DT, car, { x: car.x, z: car.z }, crowd ? crowd.people : NO_ONE);'], 'drive-core.mjs');
  // -- crowd.mjs and tumble.mjs (the game's own, run by the core's crowd): the car that touches the bicycle throws its rider,
  // from the joints as drawn
  inOrder(crowd, ['if(w.rides&&!w.fall){', 'if(player||Math.abs(car.speed)<.8||clearOfCar(w,car)>.4)return false;', 'knockOver(w,car,w.y);state.stats.knocked++;return true;'], 'crowd.mjs');
  assert.ok(tumble.includes('const begin = w.fall?.points ?? w.pointsNow?.() ?? null,'), 'tumble.mjs: the throw starts from the joints as drawn');
  // -- view.js update: a fallen rider stops and keeps the bike while near (trail) or seen (lane); each drawn rider a person;
  // a fallen one's bike draws the fall
  const update = (text) => text.slice(text.indexOf('for (const r of riders) {'));
  inOrder(update(view), ['if (r.person?.fall) { r.speed = 0; if (Math.hypot(r.x - camera.x, r.z - camera.z) < 155) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }',
    'const distance = Math.hypot(r.x - camera.x, r.z - camera.z), seen = distance < 170;',
    'if (r.person?.fall) { r.speed = 0; if (seen) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }',
    'nearby.sort((a, b) => a.distance - b.distance);', 'bike.group.position.set(r.x, y, r.z);',
    '// The rider for promenade/tumble.mjs: thrown off when the car touches the bicycle.',
    "const w = (r.person ??= { id: 907000 + r.id, type: 'cyclist', knockable: true, rides: true, v: 0 });",
    'w.pointsNow = bike.points;', 'if (w.fall) { bike.fallen(w, y, dt); continue; }', 'w.x = r.x; w.y = y; w.z = r.z; w.heading = r.heading;',
    'bike.pose(r.phase, r.roll);', 'cyclists: () => [...assigned.keys()].map((r) => r.person).filter(Boolean),'], 'view.js');
  inOrder(update(life), ['if (r.person?.fall) { r.speed = 0; if (Math.hypot(r.x - eye.x, r.z - eye.z) < nearM) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }',
    'const distance = Math.hypot(r.x - eye.x, r.z - eye.z), seen = distance < LANE_SEEN_M;',
    'if (r.person?.fall) { r.speed = 0; if (seen) nearby.push({ r, distance: 0 }); else r.person.fall = null; continue; }',
    'nearby.sort((a, b) => a.distance - b.distance);', 'drawn.push([bike.place, r.id, r.x, y, r.z, r.heading, r.phase, r.roll]);',
    '// The rider for promenade/tumble.mjs: thrown off when the car touches the bicycle.',
    "const w = (r.person ??= { id: 907000 + r.id, type: 'cyclist', knockable: true, rides: true, v: 0 });",
    'w.pointsNow = falls ? pointsOf[bike.place] : undefined;', 'if (w.fall) { falls?.fallen(bike.place, w, r.x, y, r.z, r.heading, r.phase, dt); continue; }',
    'w.x = r.x; w.y = y; w.z = r.z; w.heading = r.heading;', 'falls?.riding(bike.place, r.x, y, r.z, r.heading, r.phase);',
    'cyclists: () => [...assigned.keys()].map((r) => r.person).filter(Boolean),'], 'core/trail-life.mjs');
  // -- bikes.js createBicycle: the body by the pool's place, the joints read as drawn, the fall drawn; mirrored on the core's skeleton
  inOrder(bikes, ["import { createTumbleBody, readPoints } from '../promenade/tumble-body.js';", "import { upright } from '../promenade/tumble.mjs';",
    'const group = new T.Group(), machine = new T.Group();', 'group.add(machine);',
    'const bone = body.getObjectByName(\'Bip01_Head\'),', 'const tumble = createTumbleBody(), rest = new T.Quaternion(), turn = new T.Quaternion();',
    'let down = 0, saddled = false;', 'bone.localToWorld(headPoint.copy(prototype.head));', 'group.worldToLocal(headPoint);', 'helmet.position.copy(headPoint);',
    'points: () => readPoints(body),', 'fallen(w, y, dt) {'], 'bikes.js');
  const fallenLines = [
    'if (!saddled) { bone.getWorldQuaternion(rest).premultiply(group.getWorldQuaternion(turn).invert()); saddled = true; }',
    "const home = w.fall.phase === 'back' && Math.hypot(w.x - group.position.x, w.z - group.position.z) < 1.2;",
    'down = Math.max(0, Math.min(1, down + dt * (home ? -2.5 : 3)));',
    'const flat = down * down * (3 - 2 * down), [px, pz] = w.fall.push ?? [0, 0], yaw = group.rotation.y;',
    'machine.rotation.z = (i % 2 ? 1 : -1) * 1.45 * flat;',
    'machine.position.set((px * Math.cos(yaw) - pz * Math.sin(yaw)) * 1.3 * flat, 0.05 * flat, (px * Math.sin(yaw) + pz * Math.cos(yaw)) * 1.3 * flat);',
    'group.updateMatrixWorld(true);', 'tumble.pose(body, w, w.fall.points ?? upright(w, y));', 'wearHelmet();',
    'bone.getWorldQuaternion(helmet.quaternion).premultiply(group.getWorldQuaternion(turn).invert()).multiply(turn.copy(rest).invert());',
    'pose(phase, roll) {',
    'if (saddled) { saddled = false; down = 0; tumble.restore(); machine.rotation.z = 0; machine.position.set(0, 0, 0); helmet.quaternion.identity(); }',
  ];
  inOrder(bikes.slice(bikes.indexOf('fallen(w, y, dt) {')), fallenLines, 'bikes.js fallen and pose');
  inOrder(falls, ["import { createTumbleBody, readPoints } from '../../waterfront/promenade/tumble-body.js';", "import { upright } from '../../waterfront/promenade/tumble.mjs';",
    'const body = bodies[place % bodies.length], group = new Group();',
    'bone.localToWorld(headPoint.copy(b.head));', 'group.worldToLocal(headPoint);', 'helmet.position.copy(headPoint);',
    'if (b.saddled) { b.saddled = false; b.down = 0; b.tumble.restore(); b.machine.tilt = 0; b.machine.at = [0, 0, 0]; b.helmet.quaternion.identity(); }',
    'if (!b.saddled) { bone.getWorldQuaternion(rest).premultiply(group.getWorldQuaternion(turn).invert()); b.saddled = true; }',
    "const home = w.fall.phase === 'back' && Math.hypot(w.x - group.position.x, w.z - group.position.z) < 1.2;",
    'b.down = Math.max(0, Math.min(1, b.down + dt * (home ? -2.5 : 3)));',
    'const down = b.down, flat = down * down * (3 - 2 * down), [px, pz] = w.fall.push ?? [0, 0], yaw = group.rotation.y;',
    'b.machine.tilt = (place % 2 ? 1 : -1) * 1.45 * flat;',
    'b.machine.at = [(px * Math.cos(yaw) - pz * Math.sin(yaw)) * 1.3 * flat, 0.05 * flat, (px * Math.sin(yaw) + pz * Math.cos(yaw)) * 1.3 * flat];',
    'group.updateMatrixWorld(true);', 'b.tumble.pose(group, w, w.fall.points ?? upright(w, y));', 'wearHelmet(b);',
    'bone.getWorldQuaternion(helmet.quaternion).premultiply(group.getWorldQuaternion(turn).invert()).multiply(turn.copy(rest).invert());',
    'return readPoints(b.group);'], 'core/trail-falls.mjs');
  assert.ok(view.includes('const made = Array.from({ length: low ? 4 : 8 }, (_, i) => createBicycle(i, bodies[i % 2]));'), 'view.js: the bodies by the pool\'s place');
});

test('a person near the cab knocked over is still drawn as view.js and run-club.js pose them: their body after its clips follows the tumble by tumble-body.js and body.js (core/near-falls.mjs hands it over; tools/near-pose.mjs and TumblePose.swift pose it)', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const view = read('waterfront/promenade/view.js'), club = read('waterfront/marina-trail/run-club.js'), tumbleBody = read('waterfront/promenade/tumble-body.js');
  const body = read('waterfront/skateboard/body.js'), quaternion = read('node_modules/three/src/math/Quaternion.js');
  const nearBodies = read('visionos/core/near-bodies.mjs'), falls = read('visionos/core/near-falls.mjs'), runClub = read('visionos/core/run-club.mjs'), core = read('visionos/core/drive-core.mjs');
  const spec = read('visionos/tools/near-pose.mjs'), swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/TumblePose.swift');
  const poser = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearBodies.swift'), driveCore = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift');
  // -- view.js: a near body in a tumble is posed by it after the clips, and goes on before the glance
  inOrder(view, ['const falling=w.fall?.points??null;fallers.get(rigId)?.restore();',
    'if(isNear=w.jog?runners.add(rigId,x,y,z,w.heading,runners.drawSpeed(w,speed),step,pose):humans.add(',
    'if(falling){', 'if(!fallers.has(rigId))fallers.set(rigId,createTumbleBody());', 'fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w);', 'continue;',
    'if(fallers.has(rigId))fallers.delete(rigId);', 'if(!w.jog&&w!==pas){', 'glances.apply(root,glanceYaw('], 'view.js');
  assert.ok(view.includes('(w.fall?.points&&d<nearKeep+40||d<nearM*zoom||'), 'view.js: one in a tumble keeps a body out to nearKeep + 40');
  // (whom the crowd's tumble takes, as near-falls.spec-node.mjs and the near falls' reference pick them)
  assert.ok(read('waterfront/promenade/crowd.mjs').includes('if(state.tumble&&!w.dog&&!state.taken?.(w.id)){'), 'crowd.mjs stepPerson');
  inOrder(nearBodies, ['const falling = w.fall?.points ?? null;', 'if (w.jog) {', 'if (falling) packNearFall(falls, w);', 'continue;',
    'if (humans.add(w.id, x, y, z, w.heading, speed, step, pose, activity)) {', 'if (falling) {', 'rows.push(w.id, index, x, y, z, body.yaw, floor, 0, plays.length / 3, ...plays);',
    'packNearFall(falls, w);', 'continue;', 'let glance = 0;'], 'core/near-bodies.mjs');
  // -- run-club.js: a runner who is down is posed by the tumble after the club's clips
  inOrder(club, ['const w=a.person,down=!!w.fall?.points;', 'a.body.restore();', 'a.mixer.update(dt);', 'if(down)a.body.pose(a.model,w);'], 'run-club.js');
  inOrder(runClub, ["if (!club?.[p.leading ? 'standing' : 'jack'] || !w.fall?.points) return;", 'packNearFall(out, w);'], 'core/run-club.mjs');
  inOrder(core, ['const club = runClub && nearRecord ? runClub.fallsPacked(nearRecord) : NO_ONE, green = greenVisitors && nearRecord ? greenVisitors.fallsPacked() : NO_ONE;',
    'return Float64Array.from([...(nearBodies ? nearBodies.fallsPacked() : NO_ONE), ...club, ...green], (n) => finite(n));'], 'drive-core.mjs nearFallsPacked');
  // -- tumble-body.js: what it hands the body's pose, which core/near-falls.mjs hands the app
  for (const line of ['const ahead = [Math.sin(w.heading), 0, -Math.cos(w.heading)];',
    "const shoes = f.phase === 'air' || f.phase === 'lie' || (f.phase === 'up' && !(f.shoes > 0)) ? null : [ahead, ahead];"]) {
    assert.ok(tumbleBody.includes(line), `tumble-body.js: ${line}`);
    assert.ok(falls.includes(line), `core/near-falls.mjs no longer copies: ${line}`);
  }
  assert.ok(tumbleBody.includes('pose(root, w, points = w.fall?.points) {') && tumbleBody.includes('return body.pose(root, points, f.look ?? null, shoes);'));
  assert.ok(falls.includes('const look = f.look ?? null;'));
  // -- body.js pose, which near-pose.mjs nearTumble and TumblePose.swift follow line for line
  for (const line of ["const LIMBS = [['L_UpperArm', 'L_Forearm', 'elL', 'shL'], ['L_Forearm', 'L_Hand', 'haL', 'elL'], ['R_UpperArm', 'R_Forearm', 'elR', 'shR'], ['R_Forearm', 'R_Hand', 'haR', 'elR'],",
    "  ['L_Thigh', 'L_Calf', 'knL', 'hipL'], ['L_Calf', 'L_Foot', 'anL', 'knL'], ['R_Thigh', 'R_Calf', 'knR', 'hipR'], ['R_Calf', 'R_Foot', 'anR', 'knR']];"]) {
    assert.ok(body.includes(line), `body.js: ${line}`);
    assert.ok(spec.includes(line.replace('const LIMBS = ', '').replace(/;$/, '').trim()), `near-pose.mjs TUMBLE_LIMBS no longer copies: ${line}`);
  }
  assert.ok(swift.includes('("L_UpperArm", "L_Forearm", elL, shL), ("L_Forearm", "L_Hand", haL, elL), ("R_UpperArm", "R_Forearm", elR, shR), ("R_Forearm", "R_Hand", haR, elR),'));
  assert.ok(swift.includes('("L_Thigh", "L_Calf", knL, hipL), ("L_Calf", "L_Foot", anL, knL), ("R_Thigh", "R_Calf", knR, hipR), ("R_Calf", "R_Foot", anR, knR)]'));
  inOrder(body, [
    'bone.quaternion.copy(qp.invert().multiply(by).multiply(qa));',
    "bones = { pelvis: get('Pelvis'), spine: get('Spine1') ?? get('Spine'), neck: get('Neck'), head: get('Head'), feet: [[get('L_Foot'), get('L_Toe0')], [get('R_Foot'), get('R_Toe0')]] };",
  ], 'body.js turnWorld and find');
  inOrder(body, ['y.copy(spine).normalize();', 'z.crossVectors(left, y).normalize();', 'x.crossVectors(y, z);',
    'left.subVectors(hipL, hipR).normalize().add(c.subVectors(shL, shR).normalize());', 'spine.copy(shL).add(shR).sub(hipL).sub(hipR);'], 'body.js basis and trunk');
  inOrder(body, [
    'const face = new Vector3(0, 0, -1).applyQuaternion(r.getWorldQuaternion(q)), faced = bones.head.getWorldQuaternion(new Quaternion()).invert();',
    "trunk(from, world('L_UpperArm'), world('R_UpperArm'), world('L_Thigh'), world('R_Thigh'));",
    'trunk(to, at(new Vector3(), P[J.shL]), at(new Vector3(), P[J.shR]), at(new Vector3(), P[J.hipL]), at(new Vector3(), P[J.hipR]));',
    'turnWorld(bones.pelvis, q.copy(to).multiply(from.invert()));',
    "a.addVectors(world('L_Thigh'), world('R_Thigh')).multiplyScalar(0.5);",
    'at(b, P[J.hipL]).add(at(c, P[J.hipR])).multiplyScalar(0.5).sub(a);',
    'bones.pelvis.position.copy(bones.pelvis.parent.worldToLocal(a));',
    "a.subVectors(world('L_UpperArm'), world('R_UpperArm')).normalize();", 'at(b, P[J.shL]).sub(at(c, P[J.shR])).normalize();',
    'turnWorld(bones.spine, q.setFromUnitVectors(a, b));',
    "at(c, P[J[end]]).sub(end.startsWith('el') || end.startsWith('kn') ? at(x, P[J[start]]) : a).normalize();",
    'turnWorld(bones[p], q.setFromUnitVectors(b, c));',
    'for (const [bone, share] of [[bones.neck, 0.5], [bones.head, 1]]) {',
    'a.copy(face).applyQuaternion(faced).applyQuaternion(bones.head.getWorldQuaternion(q));',
    'const angle = Math.min(1.5, a.angleTo(b)) * share;',
    'if (angle > 1e-3) turnWorld(bone, q.setFromAxisAngle(c.crossVectors(a, b).normalize(), angle));',
    'const crown = a.set(0, 1, 0).applyQuaternion(r.getWorldQuaternion(q)).applyQuaternion(faced).applyQuaternion(bones.head.getWorldQuaternion(q));',
    'crown.addScaledVector(b, -crown.dot(b)).normalize();', 'c.copy(UP).addScaledVector(b, -b.y).normalize();',
    'const tilt = Math.atan2(x.crossVectors(crown, c).dot(b), crown.dot(c));',
    'turnWorld(bones.head, q.setFromAxisAngle(b, tilt * 0.75));',
    'a.copy(ways[i]).applyQuaternion(f.getWorldQuaternion(q)).normalize();',
    'turnWorld(f, q.setFromUnitVectors(a, at(b, feet[i]).normalize()));',
  ], 'body.js pose');
  // (the spec's and the Swift's own numbers and turns: the neck's half, the head's lean, the least angle turned)
  for (const [mine, theirs] of [['const angle = Math.min(1.5, angleTo(a, b)) * share;', 'let angle = min(1.5, angleTo(a, b)) * share'],
    ['if (angle > 1e-3) turnWorld(bone, fromAxisAngle(unit3(cross3(a, b)), angle));', 'if angle > 1e-3 { turnWorld(bone, fromAxisAngle(unit(simd_cross(a, b)), angle)) }'],
    ['turnWorld(bones.head, fromAxisAngle(b, tilt * 0.75));', 'turnWorld(bones.head, fromAxisAngle(b, tilt * 0.75))'],
    ['for (const [bone, share] of [[bones.neck, 0.5], [bones.head, 1]]) {', 'for (bone, share) in [(bones.neck, 0.5), (bones.head, 1.0)] {'],
    ["const c = unit3(sub3(P[J[end]], end.startsWith('el') || end.startsWith('kn') ? P[J[start]] : a));", 'let c = unit(P[limb.to] - (limb.fromJoint ? P[limb.from] : a))'],
    ['locals.set(qmul(qmul(qp, by), qa), j * 10 + 3);', 'locals[j].turn = multiply(multiply(qp, by), qa)']]) {
    assert.ok(spec.includes(mine), `near-pose.mjs: ${mine}`);
    assert.ok(swift.includes(theirs), `TumblePose.swift: ${theirs}`);
  }
  // (three.js's turn between two ways: its tolerance for opposite ways, which both copy)
  assert.ok(quaternion.includes('if ( r < 1e-8 ) { // the epsilon value has been discussed in #31286'));
  assert.ok(spec.includes('if (r < 1e-8) {') && swift.includes('if r < 1e-8 {'));
  // -- the app: the fall goes on its body, posed after the clips, the lift and the glance, before the top joint goes under the chain
  assert.ok(driveCore.includes('NearBody.bodies(packed: numbers("nearPoses"), falls: NearFall.falls(packed: numbers("nearFalls"))'));
  inOrder(poser, ['turnHead(body: b, locals: &locals, places: before, glance: near.glance)',
    'TumblePose.pose(bones, parents: body.parents, chain: chain, locals: &locals, root: pose.root, fall: fall)',
    'joints[top] = Self.decompose((pivot ?? matrix_identity_double4x4) * chain * locals[top].matrix)'], 'NearBodies.swift posed');
});

test('a shopper\'s canvas tote still hangs as market-bags.js and view.js hang it: from the grip of the hand on their side, turned with the body, canted out from the thigh, sized and coloured by the id, after the glance and never in a tumble (core/near-bodies.mjs says who carries one; tools/near-pose.mjs and NearTotes.swift hang it)', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const bags = read('waterfront/promenade/market-bags.js'), view = read('waterfront/promenade/view.js');
  const nearBodies = read('visionos/core/near-bodies.mjs'), core = read('visionos/core/drive-core.mjs'), spec = read('visionos/tools/near-pose.mjs');
  const swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearTotes.swift'), poser = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearBodies.swift');
  const driveCore = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift'), app = read('visionos/FogCityVision/Sources/NearPeople.swift');
  // -- market-bags.js: the grip, the turn, the cant, the size and the colour
  inOrder(bags, ["const COLORS=['#d9b785','#90a68f','#e1c8a5','#b59472','#af9a87'];",
    'const geometry=sewnTote(),material=new T.MeshStandardMaterial({vertexColors:true,roughness:.98,side:T.DoubleSide});',
    'mesh.castShadow=true;', 'if(!root||count>=capacity)return;', "const side=w.id%2?'L':'R';",
    "grip=root.getObjectByName('Bip01_'+side+'_Finger21')??root.getObjectByName('Bip01_'+side+'_Finger2');", 'if(!grip)return;',
    'grip.getWorldPosition(hand);root.getWorldPosition(rootPos);',
    'const yaw=-root.rotation.y,across=(hand.x-rootPos.x)*Math.cos(yaw)+(hand.z-rootPos.z)*Math.sin(yaw);',
    "pose.position.copy(hand);pose.rotation.order='YXZ';", "pose.rotation.set(0,root.rotation.y,Math.sign(across)*.14,'YXZ');",
    'pose.scale.setScalar(.93+(w.id%5)*.025);pose.updateMatrix();',
    'mesh.setMatrixAt(count,pose.matrix);mesh.setColorAt(count,color.set(COLORS[w.id%COLORS.length]));count++;'], 'market-bags.js add');
  // -- view.js: the bag after the glance, for the fare's rider too; none in a tumble (it continues before)
  inOrder(view, ['fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w);', 'continue;', 'if(!w.jog&&w!==pas){',
    'if(!w.robot)glances.apply(root,glanceYaw(', 'if(w.tote)bags.add(w,humans.rootOf(rigId));'], 'view.js');
  assert.ok(view.includes('const bags=createMarketBags(group,nearCap);'), 'view.js: a bag for each near body at most');
  // -- the port: who carries one, as view.js hands them over; the spec and the Swift hang it alike
  inOrder(nearBodies, ['let glance = 0;', 'const root = humans.rootOf(w.id);', 'if (w !== pas && root) {',
    'rows.push(w.id, index, x, y, z, body.yaw, floor, glance, plays.length / 3, ...plays);', 'if (w.tote && root) totes.push(w.id);'], 'core/near-bodies.mjs');
  assert.ok(core.includes('return Float64Array.from(nearBodies ? nearBodies.totesPacked() : NO_ONE, (n) => finite(n));'), 'drive-core.mjs nearTotesPacked');
  for (const [mine, theirs] of [["let grip = names.indexOf(`Bip01_${side}_Finger21`);", 'names.firstIndex(of: "Bip01_\\(side)_Finger21") ?? names.firstIndex(of: "Bip01_\\(side)_Finger2")'],
    ['const across = (hand[0] - x) * Math.cos(yaw) + (hand[2] - z) * Math.sin(yaw);', 'let across = (at.x - rootAt.x) * cos(yaw) + (at.z - rootAt.z) * sin(yaw)'],
    ["export const TOTE_COLOURS = Object.freeze(['#d9b785', '#90a68f', '#e1c8a5', '#b59472', '#af9a87']);", 'public static let colours = ["#d9b785", "#90a68f", "#e1c8a5", "#b59472", "#af9a87"]'],
    ['scale = 0.93 + (id % 5) * 0.025;', 'scale: 0.93 + Double(k) * 0.025'], ['cant = Math.sign(across) * 0.14', 'public static let cantAngle = 0.14']]) {
    assert.ok(spec.includes(mine), `near-pose.mjs: ${mine}`);
    assert.ok(swift.includes(theirs), `NearTotes.swift: ${theirs}`);
  }
  // -- the app: the carriers go on their bodies, the bag hung after the pose, drawn where it hangs
  assert.ok(driveCore.includes('totes: NearTote.carriers(packed: numbers("nearTotes"))'));
  inOrder(poser, ['pose.joints = joints', 'if near.tote {', 'pose.tote = NearTote.hung(id: near.id, rootAt: near.position, yaw: near.yaw, grips: grips[b])'], 'NearBodies.swift posed');
  inOrder(app, ['if let tote = pose.tote {', 'bag.transform = Transform(matrix: tote.transform)'], 'NearPeople.swift');
});

test('the arms of one who cheers or films a fast cab, or shakes a fist at it once up, are still raised as gestures.mjs and view.js raise them: each upper arm then forearm turned toward the gesture\'s way by its weight, after the glance, the phone between the filming hands (core/near-bodies.mjs hands the gestures over; tools/near-pose.mjs and GesturePose.swift raise the arms)', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const gestures = read('waterfront/promenade/gestures.mjs'), view = read('waterfront/promenade/view.js'), thrills = read('waterfront/promenade/thrills.mjs'), tumble = read('waterfront/promenade/tumble.mjs');
  const nearBodies = read('visionos/core/near-bodies.mjs'), core = read('visionos/core/drive-core.mjs'), spec = read('visionos/tools/near-pose.mjs');
  const swift = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/GesturePose.swift'), poser = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/NearBodies.swift');
  const driveCore = read('visionos/FogCityDriveKit/Sources/FogCityDriveKit/DriveCore.swift'), app = read('visionos/FogCityVision/Sources/NearPeople.swift');
  // -- gestures.mjs: the arms, each pose's ways, the aim, the phone
  inOrder(gestures, ["const ARMS = ['R', 'L'];", "const arms = ARMS.map((s) => ['UpperArm', 'Forearm', 'Hand'].map((n) => root.getObjectByName(`Bip01_${s}_${n}`)));",
    'rig = arms.every((arm) => arm.every(Boolean)) ? { arms } : null;',
    'from.subVectors(b.setFromMatrixPosition(child.matrixWorld), a.setFromMatrixPosition(bone.matrixWorld)).normalize();',
    'to.set(dir[0] * cos + dir[2] * sin, dir[1], dir[0] * sin - dir[2] * cos).normalize();',
    'turn.identity().slerp(swing.setFromUnitVectors(from, to), weight);', 'bone.getWorldQuaternion(world).premultiply(turn);',
    'bone.quaternion.copy(bone.parent.getWorldQuaternion(inverse).invert().multiply(world));', 'bone.updateMatrixWorld(true);',
    'const pose = POSES[kind], rig = root && pose && weight > .01 ? rigOf(root) : null;',
    'const dirs = pose(i ? -1 : 1, time, phase);', 'aim(upper, fore, dirs[0], heading, weight);', 'aim(fore, hand, dirs[1], heading, weight);',
    "if (kind !== 'film' || weight < .6) return false;",
    'a.add(b).multiplyScalar(.5); a.y += .07; a.x += Math.sin(heading) * .05; a.z -= Math.cos(heading) * .05;',
    'phone.makeRotationFromQuaternion(world.setFromAxisAngle(UP, -heading)).setPosition(a);'], 'gestures.mjs');
  // (each of the game's POSES is the spec's, word for word, in GESTURE_KINDS' order)
  const poses = [...gestures.matchAll(/^ {2}(\w+): (\(s.*),$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(poses.map(([kind]) => kind), ['cheer', 'fist', 'hands', 'laugh', 'film'], 'gestures.mjs POSES');
  for (const [kind, body] of poses) assert.ok(spec.includes(`\n  ${body},\n`), `near-pose.mjs GESTURE_POSES: ${kind}`);
  assert.ok(nearBodies.includes("export const GESTURE_KINDS = Object.freeze(['cheer', 'fist', 'hands', 'laugh', 'film']);"));
  assert.ok(swift.includes('public static let kinds = ["cheer", "fist", "hands", "laugh", "film"]'));
  // (and the Swift's ways, number for number)
  for (const [game, mine] of [['const k = Math.sin(t * 9 + p) * .16; return [[.42 * s + k, .9, .12], [.14 * s + k * 1.6, 1, .1]];', ['let k = sin(t * 9 + p) * 0.16', 'return (SIMD3(0.42 * s + k, 0.9, 0.12), SIMD3(0.14 * s + k * 1.6, 1, 0.1))']],
    ['s > 0 ? [[.5, .3, .62], [.1 + Math.sin(t * 13 + p) * .22, 1, .3 + Math.cos(t * 13 + p) * .18]] : [[-.62, -.72, -.1], [.72, -.35, .45]]', ['if s > 0 { return (SIMD3(0.5, 0.3, 0.62), SIMD3(0.1 + sin(t * 13 + p) * 0.22, 1, 0.3 + cos(t * 13 + p) * 0.18)) }', 'return (SIMD3(-0.62, -0.72, -0.1), SIMD3(0.72, -0.35, 0.45))']],
    ['const k = Math.sin(t * 5 + p) * .14; return [[.66 * s, -.35 + k, .45], [.5 * s, .75 + k, .42]];', ['let k = sin(t * 5 + p) * 0.14', 'return (SIMD3(0.66 * s, -0.35 + k, 0.45), SIMD3(0.5 * s, 0.75 + k, 0.42))']],
    ['const k = Math.sin(t * 17 + p) * .06; return [[.34 * s, -.85, .16 + k], [-.62 * s, -.12 + k, .72]];', ['let k = sin(t * 17 + p) * 0.06', 'return (SIMD3(0.34 * s, -0.85, 0.16 + k), SIMD3(-0.62 * s, -0.12 + k, 0.72))']],
    ['film: (s) => [[.3 * s, -.42, .8], [-.42 * s, .72, .62]],', ['return (SIMD3(0.3 * s, -0.42, 0.8), SIMD3(-0.42 * s, 0.72, 0.62))']]]) {
    assert.ok(gestures.includes(game), `gestures.mjs: ${game}`);
    inOrder(swift, mine, 'GesturePose.swift ways');
  }
  inOrder(swift, ['guard gesture.weight > 0.01, arms.count == 2', 'let to = TumblePose.unit(SIMD3(dir.x * cosine + dir.z * sine, dir.y, dir.x * sine - dir.z * cosine))',
    'let turn = slerp(SIMD4(0, 0, 0, 1), TumblePose.fromUnitVectors(from, to), gesture.weight)', 'let turned = TumblePose.multiply(turn, TumblePose.worldTurn(world[bone]))',
    'locals[bone].turn = TumblePose.multiply(TumblePose.conjugate(TumblePose.worldTurn(parent)), turned)',
    'let ways = NearGesture.ways(kind: gesture.kind, side: i == 0 ? 1 : -1, t: gesture.time, p: gesture.phase)', 'aim(arm.upper, arm.fore, ways.upper)', 'aim(arm.fore, arm.hand, ways.fore)',
    'guard gesture.kind == NearGesture.film, gesture.weight >= 0.6 else { return nil }', 'a.y += 0.07', 'a.x += sine * 0.05', 'a.z -= cosine * 0.05',
    'let q = TumblePose.fromAxisAngle(SIMD3(0, 1, 0), -heading)'], 'GesturePose.swift pose');
  inOrder(spec, ['const to = unit3([dir[0] * cos + dir[2] * sin, dir[1], dir[0] * sin - dir[2] * cos]);', 'const turn = slerp([0, 0, 0, 1], fromUnitVectors(from, to), weight);',
    'if (kind !== GESTURE_FILM || weight < .6) return null;', 'a[1] += .07; a[0] += sin * .05; a[2] -= cos * .05;'], 'near-pose.mjs nearGesture');
  // -- who: thrills.mjs's weight and kinds, tumble.mjs's mood once up
  inOrder(thrills, ['export function thrillWeight(w,tick){', "if(!h||h.kind==='look'||tick<h.start)return 0;", 'const k=Math.min(1,(tick-h.start)*DT/.35,(h.end-tick)*DT/.35);', 'return k<=0?0:k*k*(3-2*k);'], 'thrills.mjs thrillWeight');
  assert.ok(thrills.includes("return k<.42?'cheer':k<.74?'film':'look';"), 'thrills.mjs thrillKind');
  assert.ok(tumble.includes('w.thrill = { kind: f.mood, start: env.tick, end: env.tick + Math.round(TUMBLE.mood / DT), back: 0 };'), 'tumble.mjs: the mood once up');
  // -- view.js: put back before the glance's, laid over after the glance, the phone where it holds it, the tote after
  assert.ok(view.includes('robots?.begin(dt);gestures.begin();glances.begin();'));
  inOrder(view, ['fallers.get(rigId).pose((w.jog?runners:humans).rootOf(rigId),w);', 'continue;', 'if(!w.jog&&w!==pas){', 'if(!w.robot)glances.apply(root,glanceYaw(',
    'if(w.thrill&&!w.robot&&gestures.apply(root,w.thrill.kind,thrillWeight(w,state.tick),-root.rotation.y,time,w.id%6,phoneAt)){phones.setMatrixAt(films++,phoneAt);}',
    'if(w.tote)bags.add(w,humans.rootOf(rigId));'], 'view.js');
  // -- the port: the core lays the game's gestures over as view.js does and hands them over
  inOrder(nearBodies, ['gestures.begin();', 'glances.begin();', 'time += dt;', 'const root = humans.rootOf(w.id);', 'if (w !== pas && root) {',
    'glances.apply(root, glanceYaw(', 'if (w.thrill && !w.robot) {', 'const weight = thrillWeight(w, tick), kind = GESTURE_KINDS.indexOf(w.thrill.kind);',
    'if (gestures.apply(root, w.thrill.kind, weight, -root.rotation.y, time, w.id % 6, phoneAt)) phones.set(w.id, Array.from(phoneAt.elements));',
    'if (kind >= 0 && weight > .01) gesturing.push(w.id, kind, weight, time, w.id % 6);',
    'rows.push(w.id, index, x, y, z, body.yaw, floor, glance, plays.length / 3, ...plays);', 'if (w.tote && root) totes.push(w.id);'], 'core/near-bodies.mjs');
  assert.ok(core.includes('return Float64Array.from(nearBodies ? nearBodies.gesturesPacked() : NO_ONE, (n) => finite(n));'), 'drive-core.mjs nearGesturesPacked');
  // -- the app: the gestures go on their bodies, the arms raised after the glance and before a tumble and the tote, the phone drawn where it is held
  assert.ok(driveCore.includes('gestures: NearGesture.gestures(packed: numbers("nearGestures"))'));
  inOrder(poser, ['turnHead(body: b, locals: &locals, places: before, glance: near.glance)', 'if let gesture = near.gesture, let rig = arms[b] {',
    'pose.phone = GesturePose.pose(rig, parents: body.parents, chain: chain, locals: &locals, root: pose.root, gesture: gesture, heading: near.yaw)',
    'if let fall = near.fall, let bones = tumbles[b] {', 'pose.joints = joints', 'var placed = places(body: b, locals: locals)', 'if near.tote {'], 'NearBodies.swift posed');
  inOrder(app, ['if let tote = pose.tote {', 'if let held = pose.phone {', 'shown.transform = Transform(matrix: GesturePose.single(held))'], 'NearPeople.swift');
});

test('nobody walks through anybody, nor through a car: the drive runs main.js\'s last pass over the people and cars main.js hands it, and the crowd\'s nudge word for word', () => {
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const inOrder = (text, lines, what) => {
    let from = 0;
    for (const line of lines) { const at = text.indexOf(line, from); assert.ok(at >= 0, `${what}: ${line}`); from = at + 1; }
  };
  const main = squash(read('waterfront/main.js')), core = read('visionos/core/drive-core.mjs'), people = read('visionos/core/people.mjs');
  const crowd = read('waterfront/promenade/crowd.mjs'), space = read('waterfront/promenade/personal-space.mjs');
  // -- main.js: after the crowd's step, the pass over the groups and the cars round the player or the car
  inOrder(main, ['promenade?.step(car,riding && fare ?', 'partGroups = [crossings?.people, lagoonVisitors, shopVisitors, residents, promenade?.state.others];',
    'if (keepPeopleApart) keepApart(peopleToPart(walking.player ?? car, partGroups), { cars: carsToPart(walking.player ?? car), blocked: (x, z) => circleBlocked(world, x, z, .2), floor: promenade ? (x, z, p) => promenade.state.surface(x, z, p.base) : null, shift: partShift, kept: partKept });',
    'if (!riding && mode === \'tour\') fare = creditTrafficStop(fare, waitingFor, car.speed);'], 'main.js step');
  assert.ok(main.includes("const keepPeopleApart = params.get('apart') !== '0';"), 'main.js: on unless ?apart=0');
  assert.ok(main.includes('const notRobot = (p) => !gunplay?.taken(p.id);'), 'main.js notRobot (the uprising, not carried)');
  inOrder(main, ["const isCrowd = (p) => { const people = promenade?.state.people; if (!people) return false; if (crowdOf !== people || crowdWalkers.size !== people.length) { crowdWalkers = new Set(people); crowdOf = people; } return crowdWalkers.has(p); };",
    'const partShift = (p, dx, dz) => Boolean(promenade?.state.nudge && isCrowd(p) && promenade.state.nudge(p, dx, dz));',
    "const partKept = (p) => Boolean(isCrowd(p) && !p.dodge && p.mode !== 'cross' && Number.isFinite(p.s) && Number.isFinite(p.u));",
    'function peopleToPart(at, groups) {', 'const near = (p) => Math.abs(p.x - at.x) < 80 && Math.abs(p.z - at.z) < 80 && notRobot(p);',
    'const out = (promenade?.state.people ?? []).filter(near);', 'for (const group of groups) if (group) for (const p of group) if (near(p)) out.push(p);',
    'function carsToPart(at) {', 'const c = v.state, d = v.model?.dimensions;', 'if (!c || !d || Math.abs(c.x - at.x) > 90 || Math.abs(c.z - at.z) > 90) return;',
    'boxes.push({ x: c.x, z: c.z, heading: c.heading, hl: d.halfLength, hw: d.halfWidth, y: c.y });',
    'for (const v of traffic.vehicles) if (!v.taken && !v.gone && v.active !== false) add(v);', 'for (const v of parked.cars) if (!v.taken) add(v);',
    'const cab = taxiPark?.car ?? (walking.player && Math.abs(car.speed) < .3 ? car : null);',
    'for (const c of streetcars.state.cars) { const p = streetcars.pose(c.id); if (p && Math.abs(p.x - at.x) < 90 && Math.abs(p.z - at.z) < 90) boxes.push({ x: p.x, z: p.z, heading: p.heading, hl: streetcars.halfLength, hw: streetcars.halfWidth, y: p.y }); }',
    'for (const { body: b } of race?.bodies?.(at) ?? []) if (b?.box) boxes.push({ x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, y: b.y });',
    'const reach = Math.max(4, streetcars.halfLength + 1);', 'const out = boxes.filter((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);',
    'for (const c of city.streetLife.nearby?.({ x, z }, { fixed: true }) ?? []) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);',
    'for (const c of cablecars.nearby({ x, z })) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);',
    'for (const c of wharfCars.nearby({ x, z })) if (c.body && Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push({ x: c.x, z: c.z, r: c.r, y: c.body.y });'], 'main.js peopleToPart, carsToPart');
  // -- the drive: the same, after its crowd's step, before the run club's (main.js frame)
  inOrder(core, ['stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);', 'partPeople();', 'runClub?.step(car, DT);'], 'drive-core.mjs tick');
  inOrder(core, ['let people = context?.people ?? null, crowd = null;', 'const keepPeopleApart = options.apart !== false;', 'let crowdWalkers = new Set(), crowdOf = null;'], 'drive-core.mjs: the parting\'s own');
  inOrder(core, ['function partPeople() {', 'const groups = [crossings ? crossings.people : null, places?.visitors?.() ?? null, residents, crowd ? crowd.others : null];',
    'if (keepPeopleApart) keepApart(peopleToPart(car, groups), { cars: carsToPart(car), blocked: (x, z) => circleBlocked(world, x, z, .2), floor: crowd ? (x, z, p) => crowd.surface(x, z, p.base) : null, shift: partShift, kept: partKept });',
    "const isCrowd = (p) => { const walkers = crowd?.people; if (!walkers) return false; if (crowdOf !== walkers || crowdWalkers.size !== walkers.length) { crowdWalkers = new Set(walkers); crowdOf = walkers; } return crowdWalkers.has(p); };",
    'const partShift = (p, dx, dz) => Boolean(crowd?.nudge && isCrowd(p) && crowd.nudge(p, dx, dz));',
    "const partKept = (p) => Boolean(isCrowd(p) && !p.dodge && p.mode !== 'cross' && Number.isFinite(p.s) && Number.isFinite(p.u));",
    'const near = (p) => Math.abs(p.x - at.x) < 80 && Math.abs(p.z - at.z) < 80;', 'const out = (crowd ? crowd.people : NO_ONE).filter(near);',
    'for (const group of groups) if (group) for (const p of group) if (near(p)) out.push(p);',
    'const c = v.state, d = v.model?.dimensions;', 'if (!c || !d || Math.abs(c.x - at.x) > 90 || Math.abs(c.z - at.z) > 90) return;',
    'boxes.push({ x: c.x, z: c.z, heading: c.heading, hl: d.halfLength, hw: d.halfWidth, y: c.y });',
    'for (const v of traffic?.vehicles ?? NO_ONE) if (!v.taken && !v.gone && v.active !== false) add(v);', 'for (const v of fleet?.cars ?? NO_ONE) if (!v.taken) add(v);',
    'for (const c of rail?.cars ?? NO_ONE) { const p = railCarPose(rails, c); if (p && Math.abs(p.x - at.x) < 90 && Math.abs(p.z - at.z) < 90) boxes.push({ x: p.x, z: p.z, heading: p.heading, hl: RAIL_SPEC.car.length / 2, hw: RAIL_SPEC.car.width / 2, y: p.y }); }',
    'for (const { body: b } of race?.bodies?.(at) ?? NO_ONE) if (b?.box) boxes.push({ x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, y: b.y });',
    'const reach = Math.max(4, RAIL_SPEC.car.length / 2 + 1);', 'const out = boxes.filter((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);',
    'for (const c of kerbCircles({ x, z })) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);',
    'if (cable) for (const c of cable.nearby({ x, z })) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);',
    'if (wharfCars) for (const c of wharfCars.nearby({ x, z })) if (c.body && Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push({ x: c.x, z: c.z, r: c.r, y: c.body.y });'], 'drive-core.mjs partPeople');
  inOrder(core, ['function kerbCircles(point) {', 'if (life) return life.nearby(point, { fixed: true });', 'for (const c of kerbNear(point.x, point.z, KERB.meetM)) {',
    'for (const a of [-along, 0, along]) out.push({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body: undefined });'], 'drive-core.mjs kerbCircles');
  // (where the drive's pieces stand in for main.js's: the streetcars' pose and size, the race's bodies, the kerb cars' fixed circles, the places' visitors)
  const rails = read('waterfront/streetcar/index.js'), raceIndex = read('waterfront/race/index.js'), life = read('waterfront/street-life/index.js');
  inOrder(rails, ['const HW = SPEC.car.width / 2;', 'pose(id) {', 'return c ? { ...carPose(alignment, c), v: c.v, mode: c.mode, hold: c.hold, s: c.s, leg: c.leg } : null;', 'halfWidth: HW,', 'halfLength: SPEC.car.length / 2,'], 'streetcar/index.js');
  inOrder(raceIndex, ['bodies(point) {', 'const near = (d) => Math.abs(d.car.x - point.x) <= 14 && Math.abs(d.car.z - point.z) <= 14;',
    'return [...(daxDriving() && near(dax) ? [daxBody(dax)] : []), ...others.filter((it) => near(it.d) && !loose.has(it.key)).map((it) => daxBody(it.d, it.key, 1.4))].map((body) => ({ body }));'], 'race/index.js bodies');
  inOrder(read('visionos/core/race-session.mjs'), ['bodies(point) {', 'const near = (d) => Math.abs(d.car.x - point.x) <= 14 && Math.abs(d.car.z - point.z) <= 14;',
    'return rivals.filter((it) => near(it.d)).map((it) => ({ body: daxBody(it.d, it.key, 1.4) }));'], 'race-session.mjs bodies');
  inOrder(life, ['nearby(point, { fixed = false, onFoot = false } = {}) {', 'for (const c of carsNear(point.x, point.z, 11)) {', 'const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r;',
    'const body = onFoot ? kerbCar(c)?.body ?? kerb.body(c) : fixed ? undefined : kerb.body(c);', 'for (const a of [-along, 0, along]) out.push({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body });'], 'street-life/index.js nearby');
  assert.ok(core.includes('meetM: 11,'), 'the kerb cars met within 11 m');
  assert.ok(read('visionos/core/place-contacts.mjs').includes('visitors: () => (lagoonVisitors.length || shopVisitors.length ? lagoonVisitors.concat(shopVisitors) : NONE),'), 'the walkers, then the visitor');
  // -- the pass itself is the game's own module, imported
  assert.ok(core.includes("import { keepApart } from '../../waterfront/promenade/personal-space.mjs';"));
  assert.ok(space.includes('export function keepApart(people, { cars = () => [], blocked = () => false, floor = null, shift = null, kept = null, gap = PERSON_GAP } = {}) {'));
  // -- crowd.mjs's nudge, word for word in people.mjs over the restored state's tracks
  const from = crowd.indexOf('state.nudge=(w,dx,dz)=>{'), to = crowd.indexOf('\n  };', from);
  assert.ok(from >= 0 && to > from, 'crowd.mjs state.nudge');
  const theirs = crowd.slice(from + 'state.nudge=(w,dx,dz)=>{'.length, to);
  const at = people.indexOf('export function crowdNudge(tracks, w, dx, dz) {'), end = people.indexOf('\n}\n', at);
  assert.ok(at >= 0 && end > at, 'people.mjs crowdNudge');
  assert.equal(squash(people.slice(at + 'export function crowdNudge(tracks, w, dx, dz) {'.length, end)), squash(theirs), 'the nudge, word for word');
  assert.ok(crowd.includes('const tracks=[],tents=[],pigeons=[];') && crowd.includes('doorMove:options.doorMove??null,people,tracks,tents,pigeons,'), 'crowd.mjs: the nudge\'s tracks are the state\'s');
  assert.ok(crowd.includes('const tmp={},tmp2={};'), 'crowd.mjs: its scratch point, a module\'s own');
  assert.ok(people.includes('const nudge = (w, dx, dz) => crowdNudge(state.tracks, w, dx, dz);'));
});

test('a levelled tile\'s ground is still redrawn as the export and the grass layout redraw it (telegraph-render.js prepareTelegraphMesh)', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let at = 0;
    for (const line of lines) { const i = text.indexOf(line, at); assert.ok(i >= 0, `${what}: ${line}`); at = i + line.length; }
  };
  // -- city.js loadTile hands each tile's glb and its own driven ground to prepareTelegraphMesh, before the streamer's prepareTile
  inOrder(read('waterfront/city.js'), ['const loadTile = async (url) => {',
    'prepareTelegraphMesh(gltf.scene, terrain.map.get(id)?.ground, (x, z) => terrain.map.get(terrain.idAt(x, z))?.ground);',
    'const prepareTile = function* (group) {'], 'city.js');
  // -- which field's source it reads, and that it redraws the ground's mesh with regradeGround over that source
  inOrder(read('waterfront/city-surfaces/telegraph-render.js'), ['export function prepareTelegraphMesh(root, ground, fieldAt = () => ground) {',
    'const source = levelSource(ground) ?? telegraphSource(ground) ?? benchSource(ground);',
    "if (source && mesh.material?.name === 'ground') regradeGround(mesh, source.original, ground, source.changed, source.base);"], 'telegraph-render.js');
  const mine = read('visionos/tools/ground-cover.mjs');
  inOrder(mine, ['export function gameRegrade({ pos, nrm, col, indices }, field, cells) {',
    'const source = field ? levelSource(field) ?? telegraphSource(field) ?? benchSource(field) : null;',
    'const got = regradeGround(mesh, source.original, field, cells ?? source.changed, source.base);'], 'ground-cover.mjs');
  // (the export redraws before its water drop and conform, as the streamer's prepareTile comes after loadTile)
  const exporter = read('visionos/tools/export-scene.mjs');
  inOrder(exporter, ['gameRegrade(g, drivenField(t.name), cells)', 'const dropped = dropWaterTriangles(geo, NO_MOVE);',
    "for (const t of data) for (const layer of ['ground', 'roads', 'freeways']) {"], 'export-scene.mjs');
});

test('a walker the cab nudged aside at a crosswalk is still one only the other traffic stops for (main 3dd5611e), and the parting is on', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const inOrder = (text, lines, what) => {
    let at = 0;
    for (const line of lines) { const i = text.indexOf(line, at); assert.ok(i >= 0, `${what}: ${line}`); at = i + line.length; }
  };
  // -- crosswalks.mjs: one fallen and waiting in the tumble stands `aside`, out of `crossing`; both emptied each step
  inOrder(read('waterfront/promenade/crosswalks.mjs'), ['const sites=[],people=[],crossing=[],aside=[];', 'crossing.length=0;aside.length=0;',
    "if(w.fall){if(w.phase==='crossing'){if(w.fall.phase!=='wait')crossing.push(w);else aside.push({x:w.x,z:w.z});}continue;}",
    'return {people,sites,crossing,aside,step,reset};'], 'crosswalks.mjs');
  // -- main.js: her place handed to the traffic only, after the cab's own pace was set from `movingPeople`, then the crosswalks step
  const main = read('waterfront/main.js');
  inOrder(main, ['let pedestrianLimit = pedestrianSpeedLimit(car, movingPeople, 26.8);', 'race.impacts(contacts);',
    'if (crossings?.aside.length) movingPeople.push(...crossings.aside);',
    'traffic.update(contacts, car, simTick, movingPeople, [], peopleNear, streetViewer);', 'crossings?.step(car, traffic.vehicles, simTick, streetClosed);'], 'main.js');
  assert.equal(main.split('movingPeople.push(...crossings.aside)').length - 1, 1, 'main.js hands `aside` to nothing else');
  assert.ok(main.includes("const keepPeopleApart = params.get('apart') !== '0';"), 'main.js parts its people unless ?apart=0');
  // -- the core: the same, to its traffic call alone, and its parting on unless `apart: false`
  const core = read('visionos/core/drive-core.mjs');
  inOrder(core, ['race?.impacts(contacts);', 'traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());',
    'if (crossings) crossings.step(car, traffic.vehicles, tick + 1, streetClosed);'], 'drive-core.mjs');
  assert.equal(core.split('.concat(crossings.aside)').length - 1, 1, 'the core hands `aside` to its traffic alone');
  assert.ok(core.includes('const keepPeopleApart = options.apart !== false;'));
});

// park-life/near-bodies.js makeBody, rotate, aim, rotQ and pose as tools/near-pose.mjs nearFigure and the kit's CrowdBodyPose
// copied them (squashed, SHA-256, first 16 digits)
const FIGURE_POSE_HASH = '86e9da80e91eaa1b';

test('the nearest fans still wear the crowd\'s skinned bodies, chosen, dealt, posed and stood as fans-view.js and near-bodies.js have them', async () => {
  const { FAN_VIEW } = await import('../core/fans.mjs');
  const view = read('waterfront/race/fans-view.js'), bodies = read('waterfront/park-life/near-bodies.js');
  const core = read('visionos/core/fans.mjs'), driveCore = read('visionos/core/drive-core.mjs'), mirror = read('visionos/tools/near-pose.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  const body = (text, start, end) => {
    const from = text.indexOf(start);
    return from < 0 ? '' : text.slice(from, text.indexOf(end, from + start.length));
  };
  // -- fans-view.js: how many bodies, who is dealt which file, the nearest chosen, drawn lifted and not as figures, the card at the lifted hands
  inOrder(view, [
    'const seed = f.seed + 8 * (characterFor(f.slot) - (f.seed >>> 3) % CROWD_FILES.length);',
    `const near = createNearBodies(root, light ? ${FAN_VIEW.light.bodies} : ${FAN_VIEW.full.bodies}, { shoeContact: true });`,
    `const skinned = near.choose(visible.filter(f => f.distance < (light ? ${FAN_VIEW.light.skinned} : ${FAN_VIEW.full.skinned})));`,
    'const y = f.wy, isNear = skinned.has(f);', 'if (isNear) f.wy += near.draw(f, joints);',
    'if (!isNear || near.coming(m)) figures.person([x, y, z], heading, joints, m.d, m.look);', 'holdCard(cards.get(f.sign), f, joints);',
  ], 'fans-view.js createFans');
  // -- near-bodies.js: the file from the seed, the height it scales by, choose, and the far poses held (the headset poses each body it draws)
  inOrder(bodies, [
    'const POSE_EVERY = [[40, 0.095], [24, 0.06], [12, 0.03]];',
    'export const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];',
    'const box = new T.Box3().setFromObject(gltf.scene);', 'rec.gltf = gltf; rec.height = box.max.y - box.min.y;',
    'if (chosen.size >= max) break;', 'if (outfitFor(e)) chosen.add(e);',
    'const every = POSE_EVERY.find(([m]) => e.dist > m)?.[1] ?? 0;',
  ], 'near-bodies.js');
  const { createHash } = await import('node:crypto');
  const pieces = ['  function makeBody(url, print, phones) {', '  function rotate(bone, dq) {', '  function aim(bone, child, dir) {', '  function pose(b, e, j) {']
    .map((start) => squash(body(bodies, start, '\n  }\n') + '\n  }')).join('\n') + squash(body(bodies, '  const rotQ = (R, out) =>', '\n'));
  assert.equal(createHash('sha256').update(pieces).digest('hex').slice(0, 16), FIGURE_POSE_HASH,
    'near-bodies.js makeBody, rotate, aim, rotQ or pose changed: bring nearFigure (near-pose.mjs) and CrowdBodyPose.swift to it, run figure-bodies.spec and export-reference.mjs, then set FIGURE_POSE_HASH');
  // -- the core: the same deal, role, choice and switches
  inOrder(core, [
    "export const fanRole = (f) => (['airGuitar', 'raiseRoof', 'robot'].includes(f.action) ? 'dancer' : 'visitor');",
    'const seed = f.seed + 8 * (characterFor(f.slot) - (f.seed >>> 3) % CROWD_FILES.length);', 'return CROWD_FILES[(seed >>> 3) % CROWD_FILES.length];',
    "const upright = (fanRole(f) === 'dancer' || fanRole(f) === 'visitor') && !f.pose.ground;", 'f.mouth = j.mouth;',
    'for (const f of visible.filter((f) => f.distance < view.skinned)) {', 'if (bodyCount >= view.bodies) break;',
  ], 'core/fans.mjs');
  inOrder(driveCore, ['stand = restored ? createFanStand(restored, { light: lightView, bodyOf: nearBodyOf }) : null;',
    'return [...nearRecord.bodies, ...(nearRecord.runners ?? []), ...(nearRecord.visitors ?? [])].findIndex((b) => b.file === file);',
    'return cheering() ? stand.bodies() : noFans;'], 'drive-core.mjs');
  // -- the mirror and the kit's copy of pose, step for step
  const steps = (lang) => lang === 'js' ? [
    'const v1 = transform(position4(world, pel * 16), anchorInverse);', 'let v3 = rotate(delta, aq).map((v) => v * s);',
    'rootAt[0] += v3[0] / ws[0]; rootAt[1] += v3[1] / ws[1]; rootAt[2] += v3[2] / ws[2];',
    'let qa = rowTurn(j.Rp);', 'const half = slerp([0, 0, 0, 1], qc, 0.5);',
    "rotateBone(bones.get('Neck'), slerp([0, 0, 0, 1], qc, 0.4)); rotateBone(bones.get('Head'), slerp([0, 0, 0, 1], qc, 0.6));",
    "if (bones.has('MJaw') && j.mouth > 0.01) rotateBone(bones.get('MJaw'), fromAxisAngle([1, 0, 0], 0.22 * j.mouth));",
    "const L = actor.flip ? 'R' : 'L', R = actor.flip ? 'L' : 'R';", 'const yaw = Math.atan2(to[0] - an[0], an[2] - to[2]);',
    'const want = Math.min(j.anL[1], j.anR[1]) / s, have = Math.min(fl, fr);', 'bodyY += want - have;', '} else { anchorY += (want - have) * s; update(); }',
    'return Number.isFinite(low) && low < FEET.clearance ? Math.min(FEET.most, FEET.clearance - low) : 0;',
  ] : [
    'let v1 = TumblePose.transform(at(world[pel]), anchorInverse)', 'var v3 = TumblePose.rotate(delta, aq) * s', 'rootAt += v3 / ws',
    'var qa = rowTurn(j.Rp)', 'half = GesturePose.slerp(identity, qc, 0.5)',
    'rotateBone(bones["Neck"], GesturePose.slerp(identity, qc, 0.4)); rotateBone(bones["Head"], GesturePose.slerp(identity, qc, 0.6))',
    'if bones["MJaw"] != nil && figure.mouth > 0.01 { rotateBone(bones["MJaw"], TumblePose.fromAxisAngle(SIMD3(1, 0, 0), 0.22 * figure.mouth)) }',
    'let L = actor.flip ? "R" : "L", R = actor.flip ? "L" : "R"', 'let yaw = atan2(to.x - an.x, an.z - to.z)',
    'let want = min(j.anL.y, j.anR.y) / s, have = min(fl, fr)', 'bodyY += want - have', 'anchorY += (want - have) * s',
    'return low.isFinite && low < clearance ? min(most, clearance - low) : 0',
  ];
  inOrder(mirror, steps('js'), 'near-pose.mjs nearFigure');
  inOrder(kit('CrowdBodyPose.swift'), steps('swift'), 'CrowdBodyPose.swift');
  inOrder(kit('NearBodies.swift'), ['guard !skinned.print, heights.indices.contains(skinned.body), let height = heights[skinned.body] else { return nil }'], 'NearBodies.swift');
  // -- the app: the fans in bodies drawn with the near people, their figures not drawn, their cards lifted
  inOrder(read('visionos/FogCityVision/Sources/RaceFans.swift'), ['for fan in fans where fan.fan >= 0 && fan.fan < looks.count && lifts[fan.fan] == nil { seen.insert(fan.fan) }',
    'let at = fan.cardAt + SIMD3(0, lifts[fan.fan] ?? 0, 0)'], 'RaceFans.swift');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['nearPeople?.update(out.fanBodies.isEmpty && crowdBodies.isEmpty ? out.near : out.near + out.fanBodies + crowdBodies)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core, the mirror or the app that have moved');
});

test('the nearest of each place\'s crowd still wear the crowd\'s skinned bodies, chosen and drawn as near-crowd.js has them on a computer', () => {
  const game = read('waterfront/park-life/near-crowd.js'), bodies = read('waterfront/park-life/near-bodies.js');
  const mine = read('visionos/core/crowd-bodies.mjs'), driveCore = read('visionos/core/drive-core.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- near-crowd.js: each crowd's own pool, the nearest handed to choose, drawn in a body and not as a figure
  const NEAREST = [
    'export function nearestInView(entries, eye, dir, reach = CROWD_NEAR_M) {', 'const l = Math.hypot(dir.x, dir.z);',
    'if (e.dist < 5 || l < 0.3) return true;', 'const dx = e.wx - eye.x, dz = e.wz - eye.z;',
    'return (dx * dir.x + dz * dir.z) / l > 0.5 * Math.hypot(dx, dz);',
    'return entries.filter((e) => e.dist < reach && seen(e)).sort((a, b) => a.dist - b.dist)', '.filter((e, i) => e.dist < CLOSE_M || i < FAR_BODIES);',
  ];
  inOrder(game, ['export const CROWD_NEAR_MAX = 14, FAR_BODIES = 8, CROWD_NEAR_M = 45;', ...NEAREST,
    'const near = on ? bodies ?? createNearBodies(parent, max, { shoeContact: true }) : null;',
    'for (const e of entries) e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);',
    'chosen = near.choose(nearestInView(entries, eye, dir, reach));',
    'const j = e.body ? jointsOf(e.body, e.m.d, e.at) : solvePose(e.m.d, e.pose);',
    'if (body) { near.draw(e, j); shown.add(e.m); }', 'if (!body || near.coming?.(e.m)) figures.person([e.wx, e.wy, e.wz], e.wh, j, e.m.d, e.m.look);',
  ], 'near-crowd.js');
  // (every place's crowd the drive carries has its own pool: none hands `bodies` over)
  inOrder(read('waterfront/wharf-west/crowd.js'), ['const crowd = createNearCrowd(parent, figures), phones = bodiesHere() ? createPhones(parent, 8) : null;'], 'wharf-west/crowd.js');
  inOrder(game, ['const crowd = createNearCrowd(parent, figures, { on, bodies, after: drawn, shade, max, knock });'], 'near-crowd.js livingCrowd');
  inOrder(read('waterfront/aquatic-park/life.js'), ["livingCrowd(group, figures, people, { centre: [-2660, -1240], radius: 230 });"], 'aquatic-park/life.js');
  inOrder(bodies, ['export const CLOSE_M = 12;', 'export const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];',
    "const upright = (e.m.role === 'dancer' || e.m.role === 'visitor') && !e.pose.ground;",
    'if (chosen.size >= max) break;', 'if (outfitFor(e)) chosen.add(e);'], 'near-bodies.js');
  // -- the core: the same numbers and nearestInView, handed no direction; each crowd adds whom it draws after the figure
  inOrder(mine, ['export const CROWD_BODIES = Object.freeze({ max: 14, far: 8, reach: 45, close: 12, firstId: 10e6 });',
    'export const outfitOf = (m) => CROWD_FILES[(m.seed >>> 3) % CROWD_FILES.length];', ...NEAREST,
    "const upright = (e.m.role === 'dancer' || e.m.role === 'visitor') && !p.ground;",
    'const chosen = nearestInView(list.map((a) => a.e), eye, ROUND, CROWD_NEAR_M).slice(0, CROWD_NEAR_MAX);'], 'core/crowd-bodies.mjs');
  inOrder(read('visionos/core/jefferson-crowd.mjs'), ['for (const e of here) e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);',
    'bodies.begin();', 'for (const e of entries) { parts[e.i] = drawFigure(recorder, e); bodies.add(e, e.i); }', 'bodies.end(eye);'], 'jefferson-crowd.mjs');
  for (const file of ['standing-crowd.mjs', 'aquatic-life.mjs']) {
    inOrder(read(`visionos/core/${file}`), ['meeting.begin(); bodies.begin();', 'e.dist = Math.hypot(e.wx - eye.x, e.wy + 1 - eye.y, e.wz - eye.z);',
      'const met = meeting.meet(e, 0);', 'parts[i] = drawFigure(recorder, met);', 'bodies.add(met, i);', 'bodies.end(eye);', 'meeting.rest(); bodies.clear();'], file);
  }
  inOrder(driveCore, ['const rows = placeCrowds.map((c) => c.bodies(nearBodyOf));', 'if (parkLife) rows.push(parkLife.bodies(nearBodyOf));', 'const size = rows.reduce((n, r) => n + r.length, 0);'], 'drive-core.mjs');
  // -- the kit and the app: posed as the fans' bodies are, their figures not drawn
  inOrder(kit('CrowdBodies.swift'), ['public var id: Int { park ? Self.parkBase + group * 64 + member : Self.idBase + (group - 9000) * 1000 + member }',
    'guard !c.print, heights.indices.contains(c.body), let height = heights[c.body], let actor = figureActor(body: c.body),',
    'let posed = figure(id: c.id, body: c.body, c.figure(height: height)) else { return nil }', 'if hidden.contains(i), at + size <= out.count {'], 'CrowdBodies.swift');
  inOrder(kit('DriveLoop.swift'), ['crowdBodies = core.crowdBodies().compactMap { person in', 'guard let body = poser.crowdPosed(person) else { return nil }',
    'hidden[person.group, default: []].insert(person.member)'], 'DriveLoop.swift');
  inOrder(read('visionos/FogCityVision/Sources/DriveSession.swift'), ['let crowdBodies = model.crowdBodies ? out.crowdBodies : []',
    'nearPeople?.update(out.fanBodies.isEmpty && crowdBodies.isEmpty ? out.near : out.near + out.fanBodies + crowdBodies)',
    'let hidden = model.crowdBodies && nearPeople != nil ? out.crowdHidden : [:]',
    'parkLife?.update(out.parkLife, poses: hidden.isEmpty ? out.parkPoses : (out.parkLife?.hiding(hidden, in: out.parkPoses) ?? out.parkPoses), read: out.parkRead)'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core, the kit or the app that have moved');
});

test('the free-roam flow still runs the game\'s own modules under index.js\'s glue, its card as view.js draws it', () => {
  const game = read('waterfront/flow/index.js'), view = read('waterfront/flow/view.js'), loops = read('waterfront/loops/index.js');
  const mine = read('visionos/core/flow-session.mjs'), driveCore = read('visionos/core/drive-core.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the game: one of the loops, handed main.js's storage and meter; its glue
  inOrder(loops, ["import { attachFlow } from '../flow/index.js';", "['flow', attachFlow]",
    'const ctx = { ...main, params, storage: main.storage ?? null, notes: { note: say, drop: notes.drop }, emit: emitGameEvent,', 'try { mod.m.frame(f); }'], 'loops/index.js');
  inOrder(read('waterfront/loops/state.mjs'), ["const atWheel = g.mode === 'driver' && Boolean(g.car) && !onFoot && g.riding !== 'tram';",
    "loose: atWheel && !intro && !menu && !racing && !run && !mission && fare !== 'drop' && !daily && !g.autopilot && !quiet,"], 'loops/state.mjs');
  // (what the headset copies word for word, in index.js's order)
  const HAPPEN = [
    "if (h.kind === 'move') {", 'lastMove = h.label;', "} else if (h.kind === 'bank') {", 'const r = h.result, was = record.bank(r);',
    "ended = { kind: 'bank', why: h.why, points: r.points, cents: r.cents, moves: r.moves, chain: r.chain, best: was.best };",
    "view.message('bank', (best ? 'Best chain: ' : 'Banked ') + money(r.cents), movesText(r.moves) + ' · ×' + r.chain);", 'pay();',
    "} else if (h.kind === 'bust') {", 'record.bust();', "ended = { kind: 'bust', why: h.why, points: h.points, cents: 0, moves: h.moves, chain: h.multiplier, best: false };",
    "lostToBump = h.why === 'bump';", "if (!lostToBump) view.message('bust', 'Chain lost', count(h.points) + ' pts gone');",
    "} else if (h.kind === 'off') {", "view.message('off', 'Watch out for people', lostToBump ? 'Chain lost' : '', VIEW.off);", 'lostToBump = false;',
  ];
  const GATHER = [
    'const list = g.vehicles, car = g.car;', 'if (!list || !car) return 0;', 'const v = list[i], s = v?.state;',
    'if (!s || !v.active || v.taken || Math.abs(s.x - car.x) > reach || Math.abs(s.z - car.z) > reach) continue;',
    'const b = bodies[n++], dim = v.model?.dimensions;', 'b.key = v.id; b.x = s.x; b.z = s.z; b.heading = s.heading ?? 0; b.speed = s.speed ?? 0;',
    'b.hl = dim?.halfLength ?? 2.3; b.hw = dim?.halfWidth ?? 0.95;',
  ];
  const RUN = [
    'const tick = g.simTick ?? simTick;', 'const ticks = lastTick === null ? 0 : Math.max(0, Math.min(600, tick - lastTick));', 'lastTick = tick; simTick = tick;',
    'near = state.loose && !state.menu ? gather(g) : 0;', 'if (state.loose && g.car) onStreet = streets.on(g.car.x, g.car.z);',
    'const out = stepFlow(flow, g.car, bodies, near, ticks, state.loose, state.menu, onStreet);', 'for (let i = 0; i < out.length; i++) happen(out[i]);',
    'if (state.shift) view.clear();', 'view.frame(flow.chain, flow.detector.held, ticks);', 'if (record.data().owed >= RECORD.carry) pay();',
  ];
  const INFO = [
    'live: c.live, points: c.points, multiplier: c.multiplier, moves: c.moves, left: c.left, best: d.best, tips: d.tips, last: lastMove,',
    'window: c.window, held: flow.detector.held, off: flow.off, ended, street: onStreet, streets: streets.done,',
    'record: { bestMoves: d.bestMoves, bestMultiplier: d.bestMultiplier, chains: d.chains, lost: d.lost, counts: { ...d.counts }, owed: d.owed, pending: d.pending?.id ?? null, hints: Object.keys(d.hints) },',
  ];
  const SEND = ['const line = record.line(simTick);', 'if (line) send(line);', 'if (record.pending()) send(record.pending());'];
  inOrder(game, ['const REACH = 30, BODIES = 24;', 'const NOTE = Object.freeze({ best: 500, big: 2500 });', "const movesText = (n) => (n === 1 ? '1 move' : count(n) + ' moves');",
    'const record = createRecord(ctx.storage ?? null);', 'const flow = createFlow();', 'const streets = createStreetIndex(ctx.roads);',
    'if (!deadline || deadline.didTimeout) streets.add(8000);',
    'const bodies = Array.from({ length: BODIES }, () => ({ key: null, x: 0, z: 0, heading: 0, speed: 0, hl: 2.3, hw: 0.95 }));',
    "let lastTick = null, simTick = 0, near = 0, lastMove = '', ended = null, lostToBump = false, onStreet = true;",
    'try { Promise.resolve(ctx.meter?.adjust?.(line.id, line.cents)).then(() => record.booked(line.id), () => {}); }', ...SEND,
    "view.move(h.label, h.gain, h.stepped, record.show(h.type + h.tier));", ...HAPPEN.slice(2),
    'function gather(g, reach = REACH) {', ...GATHER, ...RUN, "addEventListener('pagehide', () => record.flush());", ...INFO, 'view: view.info(),'], 'flow/index.js');
  inOrder(game, ["const best = was.best && r.cents >= NOTE.best;"], 'flow/index.js NOTE.best');
  // -- the card: view.js's timers, words and looks
  const FRAME = [
    "set('live');", "const k = chain.window > 0 ? Math.max(0, Math.min(BAR_STEPS, Math.ceil(chain.left / chain.window * BAR_STEPS))) : 0;",
    'if (firstLeft > 0 && (firstLeft -= ticks) <= 0) mark(false);', "if (state === 'live') set('');", "else if (state && (msgLeft -= ticks) <= 0) set('');",
  ];
  inOrder(view, ['export const VIEW = Object.freeze({ result: 150, first: 330, off: 210 });', 'const BAR_STEPS = 40;',
    'background:rgba(15,26,29,.88);border-radius:14px;padding:10px 14px 11px;box-shadow:0 6px 24px rgba(0,0,0,.35);color:#f8f1df;', 'animation:flow-in .2s ease-out}',
    '#flow-chain .fl-mult{font:800 26px/1 system-ui,sans-serif;color:#f7c774;transform-origin:left center}', '#flow-chain .fl-mult.x1{color:#8b9a9a}',
    '#flow-chain .fl-bar i{display:block;height:100%;border-radius:2px;background:#f7c774;transform-origin:left center;transition:transform .25s linear,background-color .2s}',
    '#flow-chain.held .fl-bar i{background:#96f3d1}', '#flow-chain .fl-move{margin-top:7px;color:#96f3d1;font-weight:600;white-space:nowrap}',
    '#flow-chain .fl-move span{margin-left:6px;color:#d9e0dc;', '#flow-chain .fl-msg span{display:block;margin-top:3px;color:#a9b6b3;font-size:12px}',
    '#flow-chain[data-state=bank] .fl-msg b{color:#96f3d1}', '#flow-chain[data-state=bust] .fl-msg b{color:#ff8a6b}', '#flow-chain[data-state=off] .fl-msg b{color:#ff8a6b;font-size:16px}',
    '#flow-chain .pa{animation:flow-pop-a .34s ease-out}', '#flow-chain .ma{animation:flow-move-a .24s ease-out}',
    '@keyframes flow-in{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}', '@keyframes flow-pop-a{from{transform:scale(1.32)}to{transform:none}}',
    '@keyframes flow-move-a{from{opacity:0;transform:translateX(8px)}to{opacity:1;transform:none}}', '@media (prefers-reduced-motion:reduce)',
    "const node = el('div', { id: 'flow-chain', hidden: true, attrs: { 'aria-hidden': 'true' } }, live, msg);",
    ...FRAME, "moveGain.textContent = '+' + count(gain);", 'firstLeft = first ? VIEW.first : 0;', "message(kind, title, sub = '', ticks = VIEW.result) {",
    "clear() { set(''); msgLeft = 0; mark(false); firstLeft = 0; },"], 'flow/view.js');
  // -- the core: the same glue on the drive's tick, its card without a page
  inOrder(mine, ["import { createFlow, stepFlow } from '../../waterfront/flow/flow.mjs';", "import { createRecord, RECORD } from '../../waterfront/flow/record.mjs';",
    "import { createStreetIndex } from '../../waterfront/flow/street.mjs';", "import { VIEW } from '../../waterfront/flow/view.js';",
    "export const FLOW_SESSION = Object.freeze({ reach: 30, bodies: 24, note: Object.freeze({ best: 500, big: 2500 }), barSteps: 40 });",
    "const movesText = (n) => (n === 1 ? '1 move' : count(n) + ' moves');", ...FRAME.slice(0, 1),
    "const k = chain.window > 0 ? Math.max(0, Math.min(FLOW_SESSION.barSteps, Math.ceil(chain.left / chain.window * FLOW_SESSION.barSteps))) : 0;", ...FRAME.slice(2),
    "text.moveGain = '+' + count(gain);", 'firstLeft = first ? VIEW.first : 0;', "message(kind, title, sub = '', ticks = VIEW.result) {",
    "clear() { set(''); msgLeft = 0; mark(false); firstLeft = 0; },",
    'const record = createRecord(host.storage ?? null, () => (host.now ? host.now() : 0));', 'while (!streets.done) streets.add(8000);',
    'const bodies = Array.from({ length: FLOW_SESSION.bodies }, () => ({ key: null, x: 0, z: 0, heading: 0, speed: 0, hl: 2.3, hw: 0.95 }));',
    "let lastTick = null, simTick = 0, near = 0, lastMove = '', ended = null, lostToBump = false, onStreet = true;",
    'try { Promise.resolve(host.meter?.adjust?.(line.id, line.cents)).then(() => record.booked(line.id), () => {}); }', ...SEND,
    "view.move(h.label, h.gain, h.stepped, record.show(h.type + h.tier));", ...HAPPEN.slice(2, 5), 'const best = was.best && r.cents >= FLOW_SESSION.note.best;', ...HAPPEN.slice(5),
    'function gather(g, reach = FLOW_SESSION.reach) {', ...GATHER.slice(0, 2), 'for (let i = 0; i < list.length && n < FLOW_SESSION.bodies; i++) {', ...GATHER.slice(2),
    ...RUN, 'step(g, game) { const state = loopState(g, game); run(g, state); return state; },', ...INFO, 'flush: () => record.flush(),'], 'core/flow-session.mjs');
  inOrder(driveCore, ["'garage', 'garageVersion',", "'flow', 'flowVersion',",
    "const flow = harness || options.flow === false ? null : createFlowSession({ roads, storage: hintStore, meter: ownMeter ? walletMeter : null, now: () => playgroundWall,",
    // (after the Playground's step on a put-back tick, and after the garage's on every other, as loops/index.js runs after main.js's frame)
    'stepPlayground(guided); stepFlow(guided); return frame();', 'stepPlayground(guided); stepGarage(); stepFlow(guided);',
    "const g = { mode: guided ? 'tour' : 'driver', car, walking: null, riding: null, fare: shift?.fare ?? null, menuOpen: false, autopilot: null,", 'vehicles: traffic?.vehicles ?? null, simTick: tick };',
    "const look = { mission: Boolean(getaway?.live()), paid: getaway?.phase() === 'result', racing: Boolean(race?.keyMap()), run: playground?.loopRun() ?? null,",
    'shift: Boolean(shift), daily: false, card: Boolean(playground?.resultUp()) || Boolean(getaway?.listUp()), map: false, quiet: false, calm: false };', 'if (flow) flow.frame(g, loopsNow);',
    'flow: flow ? flow.cardState() : 0, flowVersion: flow ? flow.version() : 0',
    'flowText: () => (flow ? flow.card() : null),', 'flowFlush: () => { if (flow) flow.flush(); if (career) career.flush(); if (requests) requests.flush(); if (gigs) gigs.flush(); },'], 'drive-core.mjs');
  // -- the kit and the app: read when the card moves, drawn in the game's colours, written as the drive leaves sight
  inOrder(kit('FlowCard.swift'), ['case hidden = "", live, bank, bust, off', 'public static let ground = "#0f1a1d", groundOpacity = 0.88',
    'public static let text = "#f8f1df", gold = "#f7c774", grey = "#8b9a9a", mint = "#96f3d1", moveGain = "#d9e0dc"', 'public static let quiet = "#a9b6b3", coral = "#ff8a6b", trackOpacity = 0.14',
    'public var titleColor: String { state == .bank ? Colors.mint : Colors.coral }'], 'FlowCard.swift');
  inOrder(kit('DriveFields.swift'), ['case garage, garageVersion', 'case flow, flowVersion'], 'DriveFields.swift');
  inOrder(kit('DriveLoop.swift'), ['hasFlow = core.flowCard() != nil', 'if hasFlow { core.flowFlush(); eventsBetween += core.takeEvents() }',
    'var events: [DriveEvent] = eventsBetween', 'let version = Int(frame[.flowVersion])', 'flowNow = frame[.flow] > 0.5 ? core.flowCard() : nil', 'hud.flow = flowNow'], 'DriveLoop.swift');
  inOrder(read('visionos/FogCityVision/Sources/Panels.swift'), ['.scaleEffect(pop, anchor: .leading)', '.animation(still ? nil : .linear(duration: 0.25), value: card.bar)',
    '.animation(still ? nil : .linear(duration: 0.2), value: card.held)', '.offset(y: came || still ? 0 : -9)', 'withAnimation(.easeOut(duration: 0.2)) { came = true }',
    'pop = 1.32', 'withAnimation(.easeOut(duration: 0.34)) { pop = 1 }', 'withAnimation(.easeOut(duration: 0.24)) { slide = 0 }', '.accessibilityHidden(true)',
    'if race == nil, model.hud.raceCard == nil, let card = model.hud.flow {', 'FlowCardView(card: card, still: model.reduceMotion)'], 'Panels.swift');
  inOrder(read('visionos/FogCityVision/Sources/DriveView.swift'), ['if now != .active, model.phase == .driving, !model.autodrive { model.send(.pause) }'], 'DriveView.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core, the kit or the app that have moved');
});

test('the loops\' sounds still run the game\'s own schedule, chain follower and pad rule under index.js\'s glue, its cues as its player renders them', () => {
  const game = read('waterfront/loop-sounds/index.js'), pad = read('waterfront/loop-sounds/pad.js'), flowGame = read('waterfront/flow/index.js');
  const mine = read('visionos/core/loop-sounds.mjs'), flow = read('visionos/core/flow-session.mjs'), driveCore = read('visionos/core/drive-core.mjs'), bridge = read('visionos/core/bridge.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`), app = (f) => read(`visionos/FogCityVision/Sources/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the game: its moments, its frame and its pad, as the core mirrors them
  const HANDLER = ['if (!cueOfEvent(e, pair)) return;', "if (e.type === 'flow') banks++;", 'schedule.push(pair[0], pair[1]);'];
  const FRAME = [
    'if (chain) { const c = followChain(memo, chain, banks); if (c) schedule.push(c, memo.p); }',
    'facts.hold = holdNow(s);',
    'if (!facts.hold && !facts.silent && (schedule.waiting() > 0 || schedule.pingSoon(LINE_EVERY + f.ticks, facts.band, facts.metres))) {',
    'if ((lineWait -= f.ticks) <= 0) { lineWait = LINE_EVERY; lineNow = linePlaying(audio); }', '} else { lineWait = 0; lineNow = false; }', 'facts.line = lineNow;',
    'if (schedule.waiting() > 0) { if (facts.hold) heldFrames++; else if (facts.line && !facts.silent) lineFrames++; }',
    'pad.frame(f.ticks, Boolean(s.driving || s.onFoot));', 'const out = schedule.frame(context && !facts.silent ? context.currentTime : f.t, f.ticks, facts);',
    'for (let i = 0; i < out.felt; i++) pad.pulse(out.feel[i]);', 'if ((out.n || out.ping) && !facts.silent) {',
  ];
  inOrder(game, ['const LINE_EVERY = 6;', 'const schedule = createSchedule();', 'const memo = createChainMemo();',
    'const facts = { hold: true, line: false, silent: true, band: 0, metres: Infinity };', ...HANDLER,
    "}, ['flow', 'rank', 'gig', 'district', 'relic', 'request', 'happening', 'feat', 'regular', 'lost', 'grip', 'viewer', 'angel', 'coldchain', 'mixer', 'mission']);",
    'try { chain ??= api.module(\'flow\')?.chain?.() ?? null; } catch { chain = null; }',
    "const shown = (el) => Boolean(el && (!el.hidden || el.dataset?.air === '1'));", "if (shown(bayfm)) { lineWhy = 'bayfm'; return true; }",
    'if (s.hold || s.racing) return true;', 'voices.play(scoreOf(e.id, e.p), e.at);', ...FRAME], 'loop-sounds/index.js');
  inOrder(pad, ['const EVERY = 20;', "target.addEventListener?.('gamepadconnected', () => { connected = true; wait = 0; });",
    "target.addEventListener?.('keydown', () => watch.other(now()), opts);", 'if (!connected || !playing || (wait -= ticks) > 0) return;', 'wait = EVERY;',
    'if (!pad) { connected = false; return; }', 'if (padActive(pad)) watch.pad(now());', 'if (!list || !connected || !watch.driving(now())) return false;',
    "act.playEffect('dual-rumble', { startDelay: 0, duration: p.ms, strongMagnitude: p.strong, weakMagnitude: p.weak })"], 'loop-sounds/pad.js');
  inOrder(read('visionos/../waterfront/menu-starts/grid.js'), ["caption.dataset.air = heard ? '1' : '';", "caption.hidden = $('caption-toggle').hidden = !line || heard;"], 'grid.js openRadio');
  inOrder(flowGame, ["ended = { kind: 'bank', why: h.why, points: r.points, cents: r.cents, moves: r.moves, chain: r.chain, best: was.best };", "ctx.emit('flow', r);"], 'flow/index.js');
  // -- the core: the same glue on the display's frames
  inOrder(mine, ["import { createSchedule } from '../../waterfront/loop-sounds/schedule.mjs';",
    "import { createChainMemo, cueOfEvent, followChain } from '../../waterfront/loop-sounds/moments.mjs';",
    "import { PULSES, createPadWatch, padActive } from '../../waterfront/loop-sounds/pad.mjs';",
    'export const LOOP_SOUNDS = Object.freeze({ lineEvery: 6, padEvery: 20 });',
    "export const LOOP_EVENTS = Object.freeze(['flow', 'rank', 'gig', 'district', 'relic', 'request', 'happening', 'feat', 'regular', 'lost', 'grip', 'viewer', 'angel', 'coldchain', 'mixer', 'mission']);",
    'const schedule = createSchedule();', 'const memo = createChainMemo();', 'const facts = { hold: true, line: false, silent: true, band: 0, metres: Infinity };', ...HANDLER,
    'if (!connected && first()) { connected = true; padWait = 0; }', 'if (!connected || !playing || (padWait -= ticks) > 0) return;', 'padWait = LOOP_SOUNDS.padEvery;',
    'if (!pad) { connected = false; return; }', 'if (padActive(pad)) watch.pad(t * 1000);', 'if (!list || !connected || !watch.driving(t * 1000)) return false;',
    'if (c) { const cue = followChain(memo, c, banks); if (cue) schedule.push(cue, memo.p); }', 'facts.hold = Boolean(paused || s.hold || s.racing);',
    'if (!facts.hold && !facts.silent && (schedule.waiting() > 0 || schedule.pingSoon(LOOP_SOUNDS.lineEvery + ticks, facts.band, facts.metres))) {',
    'if ((lineWait -= ticks) <= 0) { lineWait = LOOP_SOUNDS.lineEvery; try { lineNow = Boolean(host.line?.()); } catch { lineNow = false; } }', FRAME[4], FRAME[5], FRAME[6],
    'padFrame(ticks, Boolean(s.driving || s.onFoot));', 'const out = schedule.frame(t, ticks, facts);', 'for (let i = 0; i < out.felt; i++) pulse(out.feel[i], felt);',
    'if (out.n && !facts.silent) {', 'cues.push({ id: e.id, p: e.p, at: e.at, delay: Math.max(0, e.at - t) });'], 'core/loop-sounds.mjs');
  inOrder(flow, ["ended = { kind: 'bank', why: h.why, points: r.points, cents: r.cents, moves: r.moves, chain: r.chain, best: was.best };", "host.emit?.('flow', r);"], 'core/flow-session.mjs');
  inOrder(driveCore, ["import { createLoopSounds, LOOP_CUES, LOOP_EVENTS } from './loop-sounds.mjs';",
    'let loopSounds = null, loopsNow = null, loopPad = null, loopsTick = null, loopsRaced = false, finishShowEnd = -1, parkNoteEnd = -1;', 'emit: bus.emit });',
    "loopSounds = flow && options.loopSounds !== false ? createLoopSounds({ chain: () => flow.chain(), line: () => Boolean(bayFm?.line), pad: () => loopPad }) : null;",
    'if (loopSounds) bus.on((e) => loopSounds.on(e), LOOP_EVENTS);', 'loopsNow = loopState(g, look);', 'const PAD_AT_REST = Object.freeze({ connected: true, axes: Object.freeze([0]), buttons: Object.freeze([]) });',
    'loopPad = loopPad && PAD_AT_REST;', 'if (Object.values(keys).some(Boolean)) loopSounds?.other();', 'loopPad = padOf(pad);',
    'const stepAssist = (options) => (loopPad = loopPad && PAD_AT_REST, loopSounds?.other(),', 'const stepRaceDriver = (options) => (loopPad = loopPad && PAD_AT_REST,',
    'const ticks = loopsTick === null ? 0 : Math.max(0, tick - loopsTick);', 'return loopSounds.frame({ dt: Number(dt) || 0, ticks, state: loopsNow, silent: Boolean(silent), paused: Boolean(paused) });'], 'drive-core.mjs');
  inOrder(bridge, ['export const LOOP_ROW = 5;', 'loopCues(dt, silent, paused) {', 'rows.set([0, LOOP_CUES.indexOf(c.id), c.p, c.delay, 0], k);', 'rows.set([1, p.at, p.ms, p.strong, p.weak], k);'], 'bridge.mjs');
  // -- the kit and the app: each display frame's cues played on time in the car, a bank's pulse on the controller
  inOrder(kit('LoopCues.swift'), ['public var clip: String { "\\(id)-\\(p)" }',
    'public static let ids = ["tick", "lift", "loss", "bank", "gig", "rank", "district", "find", "set", "ping"]', 'public static let row = 5'], 'LoopCues.swift');
  inOrder(kit('DriveCore.swift'), ['LoopCues(packed: numbers("loopCues", [dt, silent ? 1 : 0, paused ? 1 : 0]))'], 'DriveCore.swift');
  inOrder(kit('DriveLoop.swift'), ['public var sound = true', 'let nosVoice = core.nosVoice(dt: dt, silent: phase != .driving || hold.holdsSim)',
    'let loopCues = core.loopCues(dt: dt, silent: !inputs.sound, paused: phase == .paused)', 'getaway: getawayThings, loopCues: loopCues)'], 'DriveLoop.swift');
  inOrder(kit('DriveRunner.swift'), ['loopCues.append(tick.step.loopCues)', 'getaway: shown.getaway, loopCues: loopCues)'], 'DriveRunner.swift');
  inOrder(kit('DrivePresenter.swift'), ['getaway: step.getaway, loopCues: step.loopCues)'], 'DrivePresenter.swift');
  inOrder(kit('SceneData.swift'), ['public var loop: [String: String]?'], 'SceneData.swift');
  inOrder(app('DriveAudio.swift'), ['for _ in 0..<4 {', 'func playLoop(_ cue: LoopCues.Cue) {',
    'let when = cue.delay > 0.001 ? AVAudioTime(hostTime: mach_absolute_time() + AVAudioTime.hostTime(forSeconds: cue.delay)) : nil'], 'DriveAudio.swift');
  inOrder(app('DriveSession.swift'), ['for (clip, file) in manifest.audio.loop ?? [:] where clip != "source" { loopCues[clip] = dir.appendingPathComponent(file) }',
    'finishCues: finishCues, loopCues: loopCues)', 'inputs.sound = audio?.started ?? false', 'for cue in out.loopCues.cues { audio.playLoop(cue) }',
    'if model.rumble {', 'for pulse in out.loopCues.pulses {', 'pad.rumble(rumble)', 'input.rumble(pulse.pulse)'], 'DriveSession.swift');
  inOrder(read('visionos/tools/export-scene.mjs'), ["audio.loop = { source: 'waterfront/loop-sounds/score.mjs' };", 'for (const clip of LOOP_SOUNDS) {', 'audio.loop[clip] = `audio/loop/${clip}.wav`;'], 'export-scene.mjs');
  inOrder(read('visionos/tools/capture-loop-sounds.mjs'), ["export const PLAY_LINE = 'voices.play(scoreOf(e.id, e.p), e.at);';", 'const voices = lib.createVoices(view, ctx.destination);', 'const played = voices.play(score, 0);'], 'capture-loop-sounds.mjs');
  assert.deepEqual(missed, [], 'lines of the game, the core, the kit or the app that have moved');
});

test('the career and the HUD notes still run the game\'s own modules under career/index.js\'s and hud-notes/index.js\'s glue, on the game\'s bus', () => {
  const career = read('waterfront/career/index.js'), chip = read('waterfront/career/chip.js'), notes = read('waterfront/hud-notes/index.js'), loops = read('waterfront/loops/index.js');
  const events = read('waterfront/game-events.mjs'), mainJs = read('waterfront/main.js'), raceJs = read('waterfront/race/index.js'), flowJs = read('waterfront/flow/index.js');
  const mine = read('visionos/core/career-session.mjs'), notesMine = read('visionos/core/loop-notes.mjs'), driveCore = read('visionos/core/drive-core.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`), app = (f) => read(`visionos/FogCityVision/Sources/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- career/index.js: XP in from the bus, the back pay, settle (the cash, the events, the note) and the frame
  const TAKE = ["const got = career.take(e.type, e, env);", "if (e.type === 'relic') prizes.relicFound();", "else if (e.type === 'street') prizes.streetDriven();", 'if (!got) return;', 'chip.gain(got.xp);'];
  const COUNT = ['for (const e of edges) if (e.name) names.add(e.name);', 'env.limits = { blocks: edges.length, names: Math.max(1, names.size) };'];
  const BACK = ['if (!career.get().backPay) {', 'career.backPay(paidBack ?? { xp: 0 });', 'if (paidBack?.xp > 0) {',
    "title: 'Back pay: ' + count(paidBack.xp) + ' XP', line: 'For your earlier driving', glyph: '★', tone: 'gold', priority: 2 });",
    'if (standing(career.get().xp).rank > career.get().paid) changed = true;'];
  const SETTLE = ['function settle(s) {', 'const from = career.get().paid, to = s.rank;', 'const cents = rewardBetween(from, to);', 'career.setPaid(to);', 'for (let n = from + 1; n <= to; n++) {',
    "?.adjust?.('rank:' + n, rewardCents(n))).catch(() => {}); }", "('rank', { rank: n, title: titleOf(n), xp: s.xp });", 'won = prizes.forRanks(from, to);',
    "({ kind: 'rank', label: '', title: rankText(to, won, cents ? '+' + money(cents) : ''), glyph: String(to), tone: 'gold', priority: 2 });", 'party = to;',
    'lastUp = { from, to, cents, prizes: won.map((it) => it.id) };'];
  const FRAME = ['function frame(f) {', 'const s = standing(career.get().xp);', 'chip.set(s);', 'if (s.rank > career.get().paid) settle(s);', 'if (party && !f.state.hold', '{ party = 0; chip.celebrate(); }',
    'prizes.frame(f.ticks);', 'sinceSave += f.dt;', '&& career.dirty()) { sinceSave = 0; career.save(); }', 'const saveNow = () => { if (career.dirty()) career.save(); };'];
  inOrder(career, ["const EARNING = Object.freeze(['fare', 'race', 'challenge', 'postcard', 'daily', 'flow', 'street', 'district', 'relic', 'gig', 'request', 'happening', 'feat', 'regular', 'lost', 'grip', 'viewer', 'angel', 'coldchain', 'mixer', 'mission']);",
    'const SAVE_EVERY = 1.2;', 'const career = createCareer(ctx.storage ?? null);', ...COUNT, 'let changed = false, party = 0, sinceSave = 0, lastUp = null;', ...TAKE, '}, EARNING);', ...BACK,
    'try { prizes.catchUp(); }', ...SETTLE, ...FRAME], 'career/index.js');
  // -- chip.js: the gain, the bar's steps and the chip's words
  const GAIN = ['pending = now < gainUntil ? pending + xp : xp;', 'gainUntil = now + 1900;'];
  inOrder(chip, ['if (s.rank !== shown.rank || s.title !== shown.title) {',
    "'Career: rank ' + s.rank + ', ' + s.title + (s.next ? ', ' + count(s.next.need) + ' XP to the next rank' : '') + '.",
    'const p = Math.round(s.progress * 200) / 200;', 'shown = { rank: s.rank, title: s.title, p };', 'if (!(xp > 0)) return;', ...GAIN, "gainEl.textContent = '+' + count(pending);",
    "{ opacity: 0, transform: rise }, { opacity: 1, transform: 'none', offset: 0.1 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' },", "{ duration: 1900, easing: 'ease-out' }",
    "glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0.85, offset: 0.55 }, { opacity: 0 }], { duration: 2400, easing: 'ease-out' });", 'if (reduced()) return;',
    "star.animate([{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(2.1) rotate(144deg)', offset: 0.35 }, { transform: 'scale(1) rotate(288deg)' }], { duration: 1100, easing: 'cubic-bezier(.2,.8,.2,1)' });",
    "num.animate([{ transform: 'translateY(6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'ease-out' });"], 'career/chip.js');
  inOrder(chip, ['#career-chip .star{color:#f7c774;', '#career-chip b{color:#ebead7;', 'background:#adc6b938;', 'transition:transform .6s cubic-bezier(.2,.8,.2,1)}',
    'border:1px solid #f7c77466;border-radius:999px;background:#142721f2;color:#f7c774;', 'box-shadow:0 0 0 1px #f7c774,0 0 18px 2px #f7c77499;'], 'career/chip.js CSS');
  // -- the core: the same glue on the drive's bus and clock, the chip without its page
  inOrder(mine, ["import { standing, titleOf, rewardCents, rewardBetween, MAX_RANK } from '../../waterfront/career/ranks.mjs';", "import { createCareer } from '../../waterfront/career/record.mjs';",
    "import { backPay, readOld } from '../../waterfront/career/backpay.mjs';", "import { createPrizes, storedRelicIds } from '../../waterfront/career/prizes.mjs';", "import { rankText } from '../../waterfront/career/rewards.mjs';",
    'saveEvery: 1.2, gainMs: 1900, barSteps: 200,', 'if (s.rank !== shown.rank || s.title !== shown.title) {',
    "aria = 'Career: rank ' + s.rank + ', ' + s.title + (s.next ? ', ' + count(s.next.need) + ' XP to the next rank' : '') + '.';",
    'const p = Math.round(s.progress * CAREER.barSteps) / CAREER.barSteps;', 'shown = { rank: s.rank, title: s.title, p };', 'if (!(xp > 0)) return;', GAIN[0], 'gainUntil = now + CAREER.gainMs;',
    "gainText: showing ? '+' + count(pending) : '',", 'const career = createCareer(host.storage ?? null, { now: host.now ?? (() => 0) });', ...COUNT, 'countCity();',
    'let changed = false, party = 0, sinceSave = 0, lastUp = null, last = null;', ...TAKE, '}, CAREER.earning);', ...BACK, 'try { prizes.catchUp(); }', ...SETTLE,
    ...FRAME.slice(0, 8), 'if (sinceSave >= CAREER.saveEvery && career.dirty()) { sinceSave = 0; career.save(); }', FRAME[9]], 'core/career-session.mjs');
  // -- hud-notes/index.js: the card's words and tones, the layer's frame and draw; loops/index.js: busy, and the race's dismiss
  const DRAW = ['if (n.seq === shownSeq) return;', 'shownSeq = n.seq;', "const label = n.label ?? KIND_LABEL[n.kind] ?? '';"];
  inOrder(notes, ["const TONES = Object.freeze({ gold: '#f7c774', mint: '#96f3d1', violet: '#b99bff', blue: '#62b8ff', coral: '#ff8a6b', pink: '#ff5fb4' });",
    "const KIND_LABEL = Object.freeze({ rank: 'Career', gig: 'Gig', street: 'Streets', district: 'Streets', relic: 'Relic', flow: 'Flow', challenge: 'Challenge', info: '' });",
    'return queue.push(n, typeof performance !== \'undefined\' ? performance.now() : 0);', 'function draw(n) {', 'if (!n) {', 'shownSeq = -1;', ...DRAW.slice(0, 2),
    "card.style.setProperty('--t', TONES[n.tone] ?? TONES.gold);", DRAW[2], "layer.setAttribute('role', 'status'); layer.setAttribute('aria-live', 'polite');", 'draw(queue.tick(ms, { hold, covered: under }));'], 'hud-notes/index.js');
  inOrder(notes, ['background:rgba(15,26,29,.9);border-left:4px solid var(--t,#f7c774);border-radius:12px;', 'animation:hud-note-in .28s ease-out}', '#hud-notes .note.out{opacity:0;transform:translateX(-10px);transition:opacity .25s,transform .25s}',
    'color:#16272b;', '#hud-notes span{display:block;color:#d9e0dc;font-size:13px}', '@keyframes hud-note-in{from{opacity:0;transform:translateX(-14px)}to{opacity:1;transform:none}}',
    '@media (prefers-reduced-motion:reduce){#hud-notes .note{animation:none}}'], 'hud-notes/index.js CSS');
  inOrder(loops, ["busy: () => state.hold || state.calm || document.body.classList.contains('album-photo') || document.body.classList.contains('finish-show') || document.body.classList.contains('story-end') || Boolean(document.getElementById('sticky-finish-note')) || Boolean(document.getElementById('lively-rating')?.classList.contains('on')) || hud.notesCovered(),",
    "if (e.type === 'result') emitGameEvent('challenge', { id: e.id, kind: e.kind, district: e.district ?? null, score: e.score, medal: e.medal ?? null, previousMedal: e.previousMedal ?? null, medalUp: Boolean(e.medalUp), isNew: Boolean(e.isNew) });",
    'state = look(g, dt);', 'if (state.racing && !raced) notes.dismiss();', 'raced = state.racing;', 'const f = { dt, ticks, t, g, state };'], 'loops/index.js');
  inOrder(notesMine, ["import { createNoteQueue } from '../../waterfront/hud-notes/queue.mjs';",
    "export const NOTE_TONES = Object.freeze({ gold: '#f7c774', mint: '#96f3d1', violet: '#b99bff', blue: '#62b8ff', coral: '#ff8a6b', pink: '#ff5fb4' });",
    "export const NOTE_LABELS = Object.freeze({ rank: 'Career', gig: 'Gig', street: 'Streets', district: 'Streets', relic: 'Relic', flow: 'Flow', challenge: 'Challenge', info: '' });",
    'function draw(n) {', 'if (!n) {', 'shownSeq = -1;', ...DRAW.slice(0, 2), "const label = n.label ?? NOTE_LABELS[n.kind] ?? '';", 'tone: NOTE_TONES[n.tone] ?? NOTE_TONES.gold,',
    'note: (n, ms) => queue.push(n, ms),', 'draw(queue.tick(ms, { hold: Boolean(hold), covered: Boolean(covered) }));'], 'core/loop-notes.mjs');
  // -- the bus: the game's own, told what main.js, race/index.js, the Playground bridge and flow/index.js tell
  inOrder(events, ['const event = Object.freeze({ ...detail, type, at: now() });'], 'game-events.mjs');
  inOrder(mainJs, ["emitGameEvent('fare',{mode:mode==='tour'?'ride_along':'drive',cents:lastReceipt.amount,quote:lastReceipt.quote,metres:lastReceipt.metres,tripId:fare.tripId});", 'meter.settle(fare).then('], 'main.js');
  inOrder(raceJs, ['if (settled.stake) Promise.resolve(meter.adjust(settled.stake.id, settled.stake.cents)).catch(() => {});',
    "emitGameEvent('race', { course: course.id, rematch: rematch?.rival ?? null, won, how: e.how, position, field: finalOrder.length, seconds: e.seconds, opening: Boolean(state.openingRun) });"], 'race/index.js');
  inOrder(flowJs, ["ctx.emit('flow', r);", 'frame(f) { run(f.g, f.state); },'], 'flow/index.js');
  inOrder(read('visionos/core/fare-session.mjs'), ["host.emit?.('fare', { mode: host.tour?.() ? 'ride_along' : 'drive', cents: lastReceipt.amount, quote: lastReceipt.quote, metres: lastReceipt.metres, tripId: fare.tripId });", 'meter.settle(fare);'], 'core/fare-session.mjs');
  inOrder(read('visionos/core/race-session.mjs'), ['if (settled.stake) meter.adjust(settled.stake.id, settled.stake.cents);',
    "env.emit?.('race', { course: course.id, rematch: null, won: settled.won, how: e.how, position: settled.position, field: keys.length, seconds: e.seconds, opening: Boolean(state.openingRun) });"], 'core/race-session.mjs');
  inOrder(read('visionos/core/flow-session.mjs'), ["host.emit?.('flow', r);", 'frame(g, state) { run(g, state); },'], 'core/flow-session.mjs');
  inOrder(driveCore, ["import { createCareerSession } from './career-session.mjs';", "import { createLoopNotes } from './loop-notes.mjs';", "import { createGameEvents } from '../../waterfront/game-events.mjs';",
    "import { loopState } from '../../waterfront/loops/state.mjs';", "'rank', 'careerVersion', 'noteVersion',",
    'const bus = createGameEvents(() => playgroundWall);', 'const loopMs = () => runMs(tick ?? 0, DT);', 'const notes = harness || options.notes === false ? null : createLoopNotes();',
    'const career = harness || options.career === false ? null : createCareerSession({ storage: hintStore, meter: ownMeter ? walletMeter : null,',
    'on: bus.on, emit: bus.emit, note: (n) => notes?.note(n, loopMs()), door: () => garage, challenges: () => playground?.markers() ?? [], roads,', 'emit: bus.emit });',
    'emit: (type, detail) => bus.emit(type, detail),', 'emit: (type, detail) => bus.emit(type, detail), tour: () => fareGuided,', 'finishShowEnd = tick + Math.round(SHOW_S / DT);',
    'parkNoteEnd = tick + Math.round(PARK_NOTE.againSeconds / DT);', 'parkNoteEnd = tick + Math.round(PARK_NOTE.seconds / DT);', 'fareGuided = Boolean(guided);',
    "if (e.type === 'result') bus.emit('challenge', { id: e.id, kind: e.kind, district: e.district ?? null, score: e.score, medal: e.medal ?? null, previousMedal: e.previousMedal ?? null, medalUp: Boolean(e.medalUp), isNew: Boolean(e.isNew) });",
    'if (!flow && !career && !notes && !requests && !bigtip && !gigs) return;', 'const notesHold = notes ? notesBusy() : false;', 'if (notes) notes.frame(loopMs(), { hold: notesHold, covered: notesCovered });', 'loopsNow = loopState(g, look);',
    'if (loopsNow.racing && !loopsRaced) notes?.dismiss();', 'loopsRaced = loopsNow.racing;', 'const f = { dt: DT, ticks: 1, t: loopsT, g, state: loopsNow };', 'if (career) career.frame(f);', 'if (flow) flow.frame(g, loopsNow);',
    'if (loopsNow?.hold || tick < finishShowEnd || tick < parkNoteEnd) return true;', 'return Boolean(lively?.note) || Boolean(lively?.rating) || Boolean(loopsHud?.notesCovered());',
    "rank: career ? career.chip().rank : 0, careerVersion: career ? career.version() : 0, noteVersion: notes ? notes.version() : 0,",
    'careerText: () => (career ? { version: career.version(), ...career.chip() } : null),', 'noteText: () => (notes ? { version: notes.version(), card: notes.card() } : null),'], 'drive-core.mjs');
  inOrder(read('visionos/core/bridge.mjs'), ['careerText: () => JSON.stringify(core.careerText()),', 'noteText: () => JSON.stringify(core.noteText()),'], 'bridge.mjs');
  // -- the kit and the app: read when they move, the note said, the chip and the card in the game's colours and times
  inOrder(kit('Career.swift'), ['public static let gold = "#f7c774", number = "#ebead7", text = "#c3d1c2", track = "#adc6b9", trackOpacity = 0x38 / 255.0',
    'public static let gainGround = "#142721", gainGroundOpacity = 0xf2 / 255.0, gainLineOpacity = 0x66 / 255.0', 'public static let gain = 1.9, glow = 2.4, star = 1.1, number = 0.42, bar = 0.6',
    'public static let swing = CubicBezier(0.2, 0.8, 0.2, 1)', 'let opacity = keyframes(p, [(0, 0), (0.1, 1), (0.8, 1), (1, 0)])', 'return (opacity, still ? 0 : keyframes(p, [(0, 5), (0.1, 0), (1, 0)]))',
    'keyframes(CubicBezier.easeOut.y(atX: elapsed / Timing.glow), [(0, 0), (0.12, 1), (0.55, 0.85), (1, 0)])', 'return (keyframes(p, [(0, 1), (0.35, 2.1), (1, 1)]), keyframes(p, [(0, 0), (0.35, 144), (1, 288)]))',
    'return (6 * (1 - p), p)', 'public var spoken: String { [label, title, line].filter { !$0.isEmpty }.joined(separator: ", ") }',
    'public static let ground = "#0f1a1d", groundOpacity = 0.9, text = "#f8f1df", line = "#d9e0dc", glyphInk = "#16272b"', 'public static let arrive = 0.28, leave = 0.25, arriveFrom = 14.0, leaveTo = 10.0'], 'Career.swift');
  inOrder(kit('DriveFields.swift'), ['case flow, flowVersion', 'case rank, careerVersion, noteVersion'], 'DriveFields.swift');
  inOrder(kit('DriveCore.swift'), ['context.setObject(kept as NSDictionary, forKeyedSubscript: "__fogCityKept" as NSString)', 'let options = "{ traffic: \\(traffic), loopFare: \\(loopFare), kept: __fogCityKept, bigtipForce: \\(forceBigTip)"',
    'decoded(CareerChip.self, "careerText")', 'decoded(HudNoteText.self, "noteText")'], 'DriveCore.swift');
  inOrder(kit('DriveLoop.swift'), ['hasCareer = core.careerChip() != nil', 'hasNotes = core.hudNote() != nil',
    'let loopsMoved = (hasCareer && Int(frame[.careerVersion]) != careerSeen) || (hasNotes && Int(frame[.noteVersion]) != noteSeen)',
    'if let shown = fresh.note, shown.seq != saidHudNote { spoken.append(DriveLoop.speech(shown.spoken)) }', 'careerNow = core.careerChip()', 'hud.career = careerNow', 'noteNow = core.hudNote()?.card', 'hud.note = noteNow'], 'DriveLoop.swift');
  inOrder(app('Panels.swift'), ['CareerChipView(chip: chip, still: model.reduceMotion)', '.onChange(of: chip.gains) { _, _ in gainAt = Date() }', '.onChange(of: chip.celebrations) { _, _ in upAt = Date() }',
    '.animation(still ? nil : .timingCurve(0.2, 0.8, 0.2, 1, duration: CareerChip.Timing.bar), value: chip.progress)', '.overlay(alignment: .leading) { Rectangle().fill(tone).frame(width: 6) }',
    'insertion: model.reduceMotion ? .identity : .opacity.combined(with: .offset(x: -HudNote.Timing.arriveFrom * 1.45))', '.animation(.easeOut(duration: HudNote.Timing.arrive), value: model.hud.note?.seq)'], 'Panels.swift');
  inOrder(app('DriveSession.swift'), ['let core = try DriveCore(bundleURL: coreURL, sliceURL: sliceURL, traffic: withTraffic, kept: kept, dice: UInt32.random(in: .min ... .max))'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core, the kit or the app that have moved');
});

test('the riders\' requests still run the game\'s own rules, sights and record under fare-requests/index.js\'s glue, and the card is card.js\'s', () => {
  const index = read('waterfront/fare-requests/index.js'), cardJs = read('waterfront/fare-requests/card.js'), loops = read('waterfront/loops/index.js'), front = read('waterfront/loops/front.mjs');
  const mine = read('visionos/core/request-session.mjs'), driveCore = read('visionos/core/drive-core.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`), app = (f) => read(`visionos/FogCityVision/Sources/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the glue, word for word in the game's and the core's (the core's host in place of ctx, its numbers in REQUESTS)
  const START = ['const record = createRecord(', 'const card = createCard();'];
  const HONK = ['if (s?.driving && !s.menu) horns++; };'];
  const MOOD = ["if (!globalThis.document?.body?.classList.contains('sticky-shift')) return { known: true, mood: null };", 'const cur = globalThis.__sticky?.info?.()?.shift?.current;',
    'if (cur?.tripId === tripId) return { known: true, mood: cur.mood ?? null };', '} catch { return { known: true, mood: null }; }', 'return { known: false, mood: null };'];
  const DECIDE = ['function decide(g, mood) {', 'const fare = g.fare;', 'let rides = 1;', 'const route = routeFacts(fare.streetRoute, fare.pickup?.s, fare.drop?.s, SIGHTS,',
    "const driven = g.mode === 'driver' && !g.autopilot && fare.manual !== false;",
    'const facts = { tripId: fare.tripId, firstFare: rides === 0, driven, mood, last: record.last(), dry: record.dry(), route, allowance: fare.allowance ?? 0 };',
    'let choice = chooseRequest(facts);', "if (forced && driven && (forced !== 'scenic' || route.sight)) choice = { kind: forced, sight: forced === 'scenic' ? route.sight : null };", 'forced = null;',
    'lastDecision = { tripId: fare.tripId, kind: choice.kind, why: choice.why ?? null, mood, sight: route.sight?.id ?? null, off: route.sight?.off ?? null, crest: route.crest };',
    'if (driven) record.boarded(choice.kind);', 'if (!choice.kind) return;', 'const judge = createJudge(choice.kind, { car: g.car, fare, horns, sight: choice.sight });',
    "const title = choice.kind === 'scenic' && choice.sight ? KINDS.scenic.title + ' · ' + choice.sight.name : KINDS[choice.kind].title;",
    'active = { tripId: fare.tripId, kind: choice.kind, judge, moment: createMoments(), quote: fare.quoteCents ?? 0, ticks: 0, asked: false, lost: 0, title, line: riderLine(choice.kind, fare.tripId, choice.sight) };'];
  const DROP = ['if (!active || e.tripId !== active.tripId) return;', 'const a = active;', 'active = null;', "if (e.mode === 'ride_along') return;", 'let paid = null;',
    'if (paid && paid.tripId !== a.tripId) paid = null;', 'const met = verdict(a.judge, paid, Boolean(paid?.depleted) || e.cents === 0);', 'const cents = met ? tipFor(a.kind, e.quote ?? a.quote) : 0;',
    "const id = 'request:' + a.tripId;", 'const line = verdictLine(a.kind, a.tripId, met);', 'if (!record.judged({ id, kind: a.kind, met, cents, title: a.title, line })) return;',
    "?.('request', { id: a.kind, tripId: a.tripId, title: a.title, met, cents });", 'if (!met || cents <= 0) misses.push({ kind: a.kind, line, met });', "}, ['fare']);"];
  const SETTLE = ["const shiftCard = () => Boolean(globalThis.document?.body?.classList.contains('sticky-shift-card'));", 'for (const line of record.owed()) {', 'if (booking.has(line.id)) continue;', 'booking.add(line.id);',
    '.meter.adjust(line.id, line.cents)); } catch { booking.delete(line.id); continue; }', 'if (!record.booked(line.id)) return;', 'const k = KINDS[line.kind];',
    "({ label: 'Rider\\'s request', title: 'Met · tip ' + money(line.cents), line: '“' + line.line + '”', kind: 'request', tone: 'mint', glyph: k?.glyph ?? '★', key: 'request', priority: 1 });",
    '}, () => {}).finally(() => booking.delete(line.id));', 'while (misses.length) {', 'const m = misses.shift(), k = KINDS[m.kind];',
    "({ label: 'Rider\\'s request', title: m.met ? 'Met' : 'Not this time', line: '“' + m.line + '”', kind: 'request', tone: 'blue', glyph: k?.glyph ?? '·', key: 'request', priority: 0 });"];
  const FRAME = ['const g = f.g, fare = g?.fare, s = f.state;',
    "if (fare?.phase === 'drop' && fare.tripId && fare.tripId !== seenTrip && !active) { seenTrip = fare.tripId; pending = { tripId: fare.tripId, ticks: 0, polled: -99 }; }",
    "if (fare?.tripId !== pending.tripId || fare.phase !== 'drop') pending = null;", 'pending.ticks += f.ticks;', 'let mood = null, known = pending.ticks >=',
    'if (!known && pending.ticks - pending.polled >= 6) { pending.polled = pending.ticks; const m = moodNow(pending.tripId); known = m.known; mood = m.mood; }', "?.('rider:' + trip)) decide(g, mood); }",
    "if (fare?.tripId === active.tripId && fare.phase === 'drop') {", 'active.lost = 0;', "if (g.mode === 'tour' || g.autopilot) { active = null; card.hide(); }",
    "if (active.kind === 'quiet' && s.driving && !s.menu) pollPad();", 'stepJudge(active.judge, g.car, fare, horns, f.ticks);', 'active.ticks += f.ticks;', 'if (!active.asked && active.ticks >=', 'active.asked = true;', 'const k = KINDS[active.kind];',
    "({ label: 'Rider\\'s request', title: active.title, line: '“' + active.line + '”', kind: 'request', tone: k.tone, glyph: k.glyph, key: 'request', priority: 1, ms: 4600 });",
    'card.now(active.moment(active.judge, active.asked, f.ticks));', '} else if (fare?.tripId !== active.tripId && (active.lost += f.ticks) >',
    "if (active && s.fare === 'drop' && fare?.tripId === active.tripId) {", 'const key = cardKey(active.judge);',
    'if (key !== shownKey || !card.isShown()) { shownKey = key; card.show(cardText(active.judge), KINDS[active.kind].tone, KINDS[active.kind].glyph); }', '} else { card.hide(); shownKey = -1; }',
    'if ((misses.length || record.hasOwed()) && !s.racing && !s.run && !s.card && !shiftCard()) settle();', 'if (record.dirty() && f.t - wrote >=', '{ wrote = f.t; record.flush(); }'];
  const INFO = ['active: active && { tripId: active.tripId, kind: active.kind, state: active.judge.state, title: active.title, line: active.line, asked: active.asked, card: cardText(active.judge) },',
    'pending: pending && { tripId: pending.tripId, ticks: pending.ticks },', 'last: lastDecision, horns, card: card.info(), owed: record.owed().map((o) => o.id), totals: record.totals(),',
    'ask(kind) { forced = KINDS[kind] ? kind : null; return forced; },', "return [{ id: 'requests-met', label: 'Requests met', value: t.met, of: t.asked, ...(t.tips ? { detail: money(t.tips) + ' in tips' } : {}) }];"];
  const IMPORTS = ["import { KINDS, chooseRequest, createJudge, createMoments, cardKey, cardText, riderLine, routeFacts, stepJudge, tipFor, verdict, verdictLine } from '", "import { SIGHTS } from '", "import { createRecord } from '"];
  inOrder(index, [...IMPORTS, 'const WRITE_S = 2;', 'const ASK_AFTER = 270;', 'const MOOD_WAIT = 60;', 'const LOST_AFTER = 180;', ...START, ...HONK, ...MOOD, ...DECIDE, ...DROP, ...SETTLE, ...FRAME, ...INFO], 'fare-requests/index.js');
  inOrder(mine, [...IMPORTS, 'export const REQUESTS = Object.freeze({ writeS: 2, askAfter: 270, moodWait: 60, lostAfter: 180, popMs: 320, popScale: 1.05 });', "const popped = lastState === 'open' && text.state === 'met';",
    ...START.slice(0, 1), 'const card = createRequestCard();', ...HONK, ...MOOD, ...DECIDE, ...DROP, ...SETTLE, ...FRAME, ...INFO], 'core/request-session.mjs');
  // -- card.js: what the card writes, its colours and its pop
  inOrder(cardJs, ['#request-card{--t:${TONES.gold};', 'padding:6px 11px 6px 13px;border-radius:12px;background:rgba(15,26,29,.78);', '#request-card::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}',
    '#request-card .rq-goal{padding-left:24px;color:#a9b8b4;font-size:12px;', '#request-card.met{--t:${TONES.mint}}', '#request-card.missed .rq-value{color:${TONES.coral}}', '#request-card.missed .rq-title,#request-card.missed .rq-goal{opacity:.7}',
    "const POP = [{ transform: 'scale(1.05)' }, { transform: 'none' }];", "el('div', { id: 'request-card', hidden: true, attrs: { role: 'status', 'aria-live': 'polite' } }", 'if (!text) return hide();',
    "if (tone !== lastTone) { node.style.setProperty('--t', TONES[tone] ?? TONES.gold); lastTone = tone; }", "const popped = lastState === 'open' && text.state === 'met';", "if (popped) try { node.animate?.(POP, { duration: 320, easing: 'ease-out' }); }"], 'fare-requests/card.js');
  // -- where the game runs it: after the loops' sounds; its card after a regular's, a note before it
  inOrder(loops, ["['sounds', attachLoopSounds],", "['requests', attachFareRequests],", 't += dt;', 'const f = { dt, ticks, t, g, state };'], 'loops/index.js');
  inOrder(front, ["{ id: 'regular-card' },", "{ id: 'request-card' },", "if (t === first) t.behind = !alone && (note === 'up' || (note === 'going' && t.id !== 'regular-card'));"], 'loops/front.mjs');
  // -- the drive: on its bus, store, wallet, fare run and horn; the frame's version, the text, the flush
  inOrder(driveCore, ["import { createRequestSession } from './request-session.mjs';", "'rank', 'careerVersion', 'noteVersion',", "'requestVersion',",
    'const requests = harness || options.requests === false ? null : createRequestSession({ storage: hintStore, meter: ownMeter ? walletMeter : null,',
    'on: bus.on, emit: bus.emit, note: (n) => notes?.note(n, loopMs()), ground, get: () => ({ fare: shift?.fare ?? null }), state: () => loopsNow,',
    'sticky: () => Boolean(run?.info().on), current: () => run?.info().current ?? null, shiftCard: () => run?.state() === FARE_RUN_STATES.over,',
    'if (!flow && !career && !notes && !requests && !bigtip && !gigs) return;', 'loopsT += DT;', 'const f = { dt: DT, ticks: 1, t: loopsT, g, state: loopsNow };', 'if (flow) flow.frame(g, loopsNow);', 'if (requests) requests.frame(f);',
    'requestVersion: requests ? requests.version() : 0,', 'flowFlush: () => { if (flow) flow.flush(); if (career) career.flush(); if (requests) requests.flush(); if (gigs) gigs.flush(); },',
    'requestText: () => (requests ? { version: requests.version(), card: requests.card() } : null),', 'askRequest: (kind) => (requests ? requests.ask(kind) : null),', 'requests?.honk();'], 'drive-core.mjs');
  inOrder(read('visionos/core/bridge.mjs'), ['requestText: () => JSON.stringify(core.requestText()),', "askRequest: (kind) => core.askRequest(String(kind)) ?? '',"], 'bridge.mjs');
  // -- the kit and the app: read when it moves, said as it comes and as it ends, in card.js's colours and pop
  inOrder(kit('RequestCard.swift'), ['public var accent: String { met ? Tones.mint : Tones.hex(tone) }', 'public var valueColor: String { missed ? Tones.coral : accent }', 'public var fade: Double { missed ? 0.7 : 1 }',
    'public var spoken: String { [title, value, goal].filter { !$0.isEmpty }.joined(separator: ", ") }', 'public static let gold = "#f7c774", mint = "#96f3d1", violet = "#b99bff", blue = "#62b8ff", coral = "#ff8a6b", pink = "#ff5fb4"',
    'default: return gold', 'public static let ground = "#0f1a1d", groundOpacity = 0.78, text = "#f8f1df", goal = "#a9b8b4"', 'public static let pop = 0.32, popScale = 1.05'], 'RequestCard.swift');
  inOrder(kit('DriveFields.swift'), ['case rank, careerVersion, noteVersion', 'case requestVersion'], 'DriveFields.swift');
  inOrder(kit('DriveCore.swift'), ['decoded(RequestCardText.self, "requestText")', 'let taken = call("askRequest", [kind]) { $0?.toString() } ?? ""'], 'DriveCore.swift');
  inOrder(kit('DriveLoop.swift'), ['public var request: RequestCard?', 'hasRequests = core.requestCard() != nil', 'let requestMoved = hasRequests && Int(frame[.requestVersion]) != requestSeen',
    'let request = fresh.request.map { "\\($0.title)|\\($0.state)" }', 'if let shown = fresh.request, request != saidRequest { spoken.append(DriveLoop.speech(shown.spoken)) }', 'requestNow = core.requestCard()?.card', 'hud.request = requestNow'], 'DriveLoop.swift');
  inOrder(app('Panels.swift'), ['struct RequestCardView: View {', 'Text(card.value).font(.system(size: 19, weight: .bold)).monospacedDigit().foregroundStyle(Color(hex: card.valueColor))',
    '.background(Color(hex: RequestCard.Colors.ground).opacity(RequestCard.Colors.groundOpacity))', 'guard !still else { return }', 'scale = RequestCard.Timing.popScale', 'withAnimation(.easeOut(duration: RequestCard.Timing.pop)) { scale = 1 }',
    '} else if model.hud.loopsFront == .request, let request = model.hud.request, model.hud.raceEnd == nil, model.hud.getaway == nil, model.hud.runCard == nil {', 'RequestCardView(card: request, still: model.reduceMotion)'], 'Panels.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core, the kit or the app that have moved');
});

test('the big tipper still runs the game\'s own rules and record under big-tipper/index.js\'s glue, its card is card.js\'s, and the column is loops/hud.js\'s', () => {
  const index = read('waterfront/big-tipper/index.js'), cardJs = read('waterfront/big-tipper/card.js'), rules = read('waterfront/big-tipper/rules.mjs'), recordJs = read('waterfront/big-tipper/record.mjs');
  const loops = read('waterfront/loops/index.js'), front = read('waterfront/loops/front.mjs'), hud = read('waterfront/loops/hud.js'), notesJs = read('waterfront/hud-notes/index.js'), raceJs = read('waterfront/race/index.js');
  const mine = read('visionos/core/bigtip-session.mjs'), column = read('visionos/core/loops-hud.mjs'), driveCore = read('visionos/core/drive-core.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`), app = (f) => read(`visionos/FogCityVision/Sources/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the glue, word for word in the game's and the core's (the core's host in place of ctx; the drive always has the card)
  const IMPORTS = ["import { BIG_TIP, REVEAL, bigTipCents, eligible, revealStep, revealWords, rollBigTip } from '", "import { createBigTipRecord } from '"];
  const NOTE = ["{ kind: 'bigtip', label: 'Fare', tone: 'gold', glyph: '$', key: 'bigtip', priority: 1, ...n }"];
  const PAID = ["if (e.type !== 'fare' || !eligible(e) || !e.tripId || record.has(e.tripId)) return;", 'if (!rollBigTip(record.data(), random(), { force })) { record.plain(); return; }', 'force = false;',
    'const cents = bigTipCents(e.cents);', 'if (!record.tipped(e.tripId, cents)) return;', 'last = { tripId: e.tripId, cents, fare: e.cents };',
    ".meter?.adjust?.('bigtip:' + e.tripId, cents)).catch(() => {}); } catch { /* the wallet line can be retried by nothing: it is a gift */ }", 'const words = revealWords(cents);',
    'show = { words, born: now(), seen: 0, met: false, late: false };'];
  const FRAME = ["}, ['fare']);", 'const t = now();', "if (!show.met && t - show.born > REVEAL.giveUp) { note({ ...show.words.then, tone: 'mint', key: 'bigtip-paid' }); tipCard.show(null); show = null; return; }",
    'tipCard.show(revealStep(show.seen, show.met ? show : { late: t - show.born > REVEAL.late }), show.words);'];
  const SEEN = ['if (!show.met) { show.met = true; show.late = t - show.born > REVEAL.late; tipCard.show(revealStep(0, show), show.words); }',
    'show.seen += Math.min(REVEAL.frameMost, Math.max(0, Number(f?.ticks) || 0) / 60);', 'if (!revealStep(show.seen, show)) { tipCard.show(null); show = null; }', 'last, force, rules: BIG_TIP,', 'showing: show && { seen: show.seen, late: show.late } })'];
  inOrder(index, [...IMPORTS, 'export function attachBigTipper(ctx, { random = Math.random, card = null, now = ', 'const record = createBigTipRecord(ctx.storage ?? null);',
    "let force = ctx.params?.get?.('bigtip') === '1', last = null;", "if (tipCard) ctx.hud?.slot?.('left', tipCard.node, { order: 9 });", ...NOTE, ...PAID, ...FRAME, 'if (ctx.hud?.onScreen?.(tipCard.node)) {', ...SEEN], 'big-tipper/index.js');
  inOrder(mine, [...IMPORTS, 'const record = createBigTipRecord(host.storage ?? null);', 'let force = Boolean(host.force), last = null;', ...NOTE, ...PAID, ...FRAME, 'if (host.onScreen?.()) {', ...SEEN,
    "node: Object.freeze({ id: 'bigtip-card', there: () => tipCard.there(), has: (c) => tipCard.has(c), calm: true }),"], 'core/bigtip-session.mjs');
  inOrder(rules, ['export const BIG_TIP = Object.freeze({ chance: 0.05, by: 30, times: 2, least: 2000, most: 8000, step: 500 });', 'export const REVEAL = Object.freeze({ first: 1.6, then: 4.2, late: 12, giveUp: 90, frameMost: 0.1 });'], 'big-tipper/rules.mjs');
  inOrder(recordJs, ["export const KEY = 'fog-city-bigtip.v1';"], 'big-tipper/record.mjs');
  // -- card.js: its colours, its entrance, what it writes and when
  const SHOW = ['if (step === shown) return;', 'shown = step;', 'const w = words?.[step] ?? {};'];
  inOrder(cardJs, ['#bigtip-card{--t:${TONES.gold};', 'background:rgba(15,26,29,.84);', 'color:#f8f1df;', '#bigtip-card.paid{--t:${TONES.mint}}', 'border-radius:50%;background:var(--t);color:#16272b;',
    '#bigtip-card .bt-line{display:block;color:#d9e0dc}', "const IN = [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }];", "node.dataset.calm = 'now';", ...SHOW.slice(0, 2),
    'if (!step) { node.hidden = true; return; }', ...SHOW.slice(2), "title.textContent = w.title ?? '';", "line.textContent = w.line ?? '';", "node.classList.toggle('paid', step === 'then');",
    "if (!still) try { node.animate?.(IN, { duration: 260, easing: 'cubic-bezier(.2,1.4,.4,1)' }); }", 'info: () => ({ step: shown, title: title.textContent, line: line.textContent })'], 'big-tipper/card.js');
  inOrder(mine, ['export const BIG_TIP_CARD = Object.freeze({ tone: TONES.gold, paid: TONES.mint, inMs: 260, inScale: 0.92, easing: Object.freeze([0.2, 1.4, 0.4, 1]) });', ...SHOW, "paid = step === 'then';"], 'core/bigtip-session.mjs (card)');
  // -- where the game runs it (after the requests, with the regulars and lost and found), the column round the modules, the notes covered
  inOrder(loops, ["['requests', attachFareRequests],", "['lostfound', attachLostFound], ['bigtip', attachBigTipper],", '|| hud.notesCovered(),', 'covered: hud.notesCovered,', 'hud.update(state);', 'hud.arrange();'], 'loops/index.js');
  inOrder(front, ["{ id: 'regular-card' },", "{ id: 'request-card' },", "{ id: 'bigtip-card', hands: true },", 'export const handsOn = (id, has) => is(id, has, \'hands\');'], 'loops/front.mjs');
  // -- hud.js: the column's bookkeeping and its CSS; the core's the same round front.mjs
  inOrder(hud, ['#loops-hud.hold .loops-col>:not([data-hold=keep]){display:none}', '#loops-hud.card .loops-col>*,#loops-hud.calm .loops-col>:not([data-calm=now]){display:none}', '#loops-hud .loops-col>[data-behind]{display:none}',
    "if (name === 'left') placed.push({ node, id: node.id, order, up: false, behind: false, marked: false, has: (c) => node.classList.contains(c) });",
    'const off = !hud || hud.hidden || q;', 'const h = Boolean(state?.hold);', 'const c = Boolean(state?.card);', 'const k = Boolean(state?.calm);', 'rest = Boolean(state?.rest);',
    "const talking = () => Boolean(captionWords() || part('race-card'));", "const captionWords = () => { const node = part('race-caption'); return node && !node.classList.contains('name-only') ? node : null; };",
    'if (hidden) { front = null; return; }', 't.there = !t.node.hidden;', "t.up = t.there && (!calm || t.node.dataset.calm === 'now');",
    "if (t.id === NOTES) note = t.node.querySelector('.note:not(.out)') ? 'up' : t.node.querySelector('.note') ? 'going' : null;", 'front = arrange(placed, note, rest, talking());',
    "for (const t of placed) if (t.behind !== t.marked) { t.marked = t.behind; t.node.toggleAttribute('data-behind', t.behind); }",
    "if (hidden !== false || hold || card || (calm && node.dataset.calm !== 'now') || coveredByCaption()) return false;", 'return leads(placed, node.id, cls, rest, talking());',
    "const onScreen = (node) => !node.hidden && shows(node) && !node.hasAttribute('data-behind');", 'const notesCovered = () => Boolean(front && handsOn(front.id, front.has)) || talking() || coveredByCaption();'], 'loops/hud.js');
  inOrder(column, ["import { NOTES, arrange, handsOn, leads } from '../../waterfront/loops/front.mjs';", "export const LOOPS_FRONT = Object.freeze({ none: 0, [NOTES]: 1, 'request-card': 2, 'bigtip-card': 3, 'gigs-tracker': 4 });",
    'placed.push({ node, id: node.id, up: false, there: false, behind: false, marked: false, has: (c) => Boolean(node.has?.(c)) });', 'slot({ id: NOTES, there: () => true, calm: false });',
    'hidden = Boolean(state?.quiet);', 'hold = Boolean(state?.hold);', 'card = Boolean(state?.card);', 'calm = Boolean(state?.calm);', 'rest = Boolean(state?.rest);',
    'if (hidden) { front = null; return; }', 't.there = Boolean(t.node.there());', 't.up = t.there && (!calm || Boolean(t.node.calm));', 'front = arrange(placed, note, rest, talking());',
    'for (const t of placed) if (t.behind !== t.marked) t.marked = t.behind;', 'if (hidden !== false || hold || card || (calm && !t?.node.calm)) return false;', 'return leads(placed, id, cls, rest, talking());',
    'const onScreen = (id) => Boolean(thing(id)?.node.there()) && standing(id);', 'const notesCovered = () => Boolean(front && handsOn(front.id, front.has)) || Boolean(talking());'], 'core/loops-hud.mjs');
  // -- the notes' card fades out for 260 ms (the column's 'going'), the notes' covered(); Dax's words on the screen
  inOrder(notesJs, ["if (card) { const old = card; card = null; old.classList.add('out'); setTimeout(() => old.remove(), 260); }", 'try { hold = Boolean(busy()); under = Boolean(covered()); } catch { hold = true; }'], 'hud-notes/index.js');
  inOrder(read('visionos/core/loop-notes.mjs'), ['export const NOTE_OUT_MS = 260;', 'if (had && !card) outAt = ms;', "state: (ms) => (card ? 'up' : outAt !== null && ms - outAt < NOTE_OUT_MS ? 'going' : null),"], 'core/loop-notes.mjs');
  inOrder(raceJs, ['const ticks = Math.round((2.6 + text.length * 0.045) * HZ);', 'const capOn = Boolean(caption && tk < caption.until);', "box.classList.toggle('name-only', !caption.text);"], 'race/index.js');
  inOrder(read('visionos/core/race-session.mjs'), ["caption: [2.6, .045],", 'caption = { text, until: state.tick + Math.round((HUD_WORDS.caption[0] + text.length * HUD_WORDS.caption[1]) * HZ) };',
    'captionWords: () => Boolean(caption && state.tick < caption.until && caption.text),'], 'core/race-session.mjs');
  inOrder(read('visionos/core/request-session.mjs'), ["node: Object.freeze({ id: 'request-card', there: () => card.isShown(), has: () => false, get calm() { return card.info().now; } }),"], 'core/request-session.mjs');
  // -- the drive: the column round the loops, the tipper on the bus, store and wallet, the card's version and the column's choice
  inOrder(driveCore, ["import { createLoopsHud } from './loops-hud.mjs';", "import { createBigTipSession } from './bigtip-session.mjs';", "'requestVersion',", "'bigtipVersion', 'loopsFront',",
    "const loopsHud = harness ? null : createLoopsHud({ talking: () => Boolean(race) && (race.captionWords() || race.phase() === 'offered' || race.cardLeft() !== null) });",
    'if (loopsHud && requests) loopsHud.slot(requests.node);', 'let bigtipDice = (Number.isFinite(options.bigtipSeed) ? options.bigtipSeed : 0x6a09e667) | 0;',
    'const bigtip = harness || options.bigtip === false ? null : createBigTipSession({ storage: hintStore, meter: ownMeter ? walletMeter : null,',
    'on: bus.on, note: (n) => notes?.note(n, loopMs()), random: bigtipRand, force: options.bigtipForce === true, now: () => loopsT,', "onScreen: () => Boolean(loopsHud?.onScreen('bigtip-card')) });",
    'if (loopsHud && bigtip) loopsHud.slot(bigtip.node);', 'if (!flow && !career && !notes && !requests && !bigtip && !gigs) return;', 'const notesCovered = Boolean(loopsHud?.notesCovered());',
    'if (notes) notes.frame(loopMs(), { hold: notesHold, covered: notesCovered });', 'loopsNow = loopState(g, look);', 'loopsHud?.update(loopsNow);', 'if (requests) requests.frame(f);', 'if (bigtip) bigtip.frame(f);',
    'loopsHud?.arrange(notes ? notes.state(loopMs()) : null);', 'return Boolean(lively?.note) || Boolean(lively?.rating) || Boolean(loopsHud?.notesCovered());',
    'bigtipVersion: bigtip ? bigtip.version() : 0, loopsFront: loopsHud ? loopsHud.front(Boolean(notes?.card())) : 0,', 'bigTipText: () => (bigtip ? { version: bigtip.version(), card: bigtip.card() } : null),'], 'drive-core.mjs');
  inOrder(read('visionos/core/bridge.mjs'), ['bigTipText: () => JSON.stringify(core.bigTipText()),'], 'bridge.mjs');
  // -- the kit and the app: read when it moves, said at each step, card.js's colours and entrance; one thing of the column at a time
  inOrder(kit('BigTipCard.swift'), ['public var accent: String { paid ? RequestCard.Tones.mint : RequestCard.Tones.gold }', 'public var spoken: String { [title, line].filter { !$0.isEmpty }.joined(separator: ", ") }',
    'public static let ground = "#0f1a1d", groundOpacity = 0.84, text = "#f8f1df", line = "#d9e0dc", badgeText = "#16272b"', 'public static let enter = 0.26, enterScale = 0.92', 'public static let easing = (0.2, 1.4, 0.4, 1.0)',
    'case none = 0, note = 1, request = 2, bigTip = 3'], 'BigTipCard.swift');
  inOrder(kit('DriveFields.swift'), ['case requestVersion', 'case bigtipVersion, loopsFront'], 'DriveFields.swift');
  inOrder(kit('DriveCore.swift'), ['bigtipForce: \\(forceBigTip)"', 'decoded(BigTipCardText.self, "bigTipText")'], 'DriveCore.swift');
  inOrder(kit('DriveLoop.swift'), ['public var bigTip: BigTipCard?', 'public var loopsFront: LoopsFront = .none', 'hasBigTip = core.bigTipCard() != nil', 'let bigTipMoved = hasBigTip && Int(frame[.bigtipVersion]) != bigTipSeen',
    'let frontMoved = Int(frame[.loopsFront]) != frontSeen', 'if let shown = fresh.bigTip, tip != saidBigTip { spoken.append(DriveLoop.speech(shown.spoken)) }', 'bigTipNow = core.bigTipCard()?.card', 'hud.bigTip = bigTipNow',
    'hud.loopsFront = LoopsFront(frame: frame[.loopsFront])'], 'DriveLoop.swift');
  inOrder(app('Panels.swift'), ['struct BigTipCardView: View {', 'BigTipCardFace(card: card, still: still).id(card.pops)', '.background(Color(hex: BigTipCard.Colors.ground).opacity(BigTipCard.Colors.groundOpacity))',
    '.scaleEffect(inside ? 1 : BigTipCard.Timing.enterScale)', 'withAnimation(.timingCurve(x1, y1, x2, y2, duration: BigTipCard.Timing.enter)) { entered = true }',
    'if model.hud.loopsFront == .note, let note = model.hud.note {', '} else if model.hud.loopsFront == .request, let request = model.hud.request,', '} else if model.hud.loopsFront == .bigTip, let tip = model.hud.bigTip {',
    'BigTipCardView(card: tip, still: model.reduceMotion)'], 'Panels.swift');
  inOrder(app('DriveSession.swift'), ['kept: kept, dice: UInt32.random(in: .min ... .max))'], 'DriveSession.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core, the kit or the app that have moved');
});

test('the gigs still run the game\'s own rules, templates and offer under gigs/index.js\'s glue, and their one line is tracker.js\'s', () => {
  const index = read('waterfront/gigs/index.js'), trackerJs = read('waterfront/gigs/tracker.js'), rules = read('waterfront/gigs/rules.mjs'), templates = read('waterfront/gigs/templates.mjs');
  const loops = read('waterfront/loops/index.js'), front = read('waterfront/loops/front.mjs');
  const mine = read('visionos/core/gigs-session.mjs'), column = read('visionos/core/loops-hud.mjs'), driveCore = read('visionos/core/drive-core.mjs'), playground = read('visionos/core/playground.mjs');
  const kit = (f) => read(`visionos/FogCityDriveKit/Sources/FogCityDriveKit/${f}`), app = (f) => read(`visionos/FogCityVision/Sources/${f}`);
  const squash = (text) => text.replace(/\s+/g, ' ').trim();
  const missed = [];
  const inOrder = (text, lines, what) => {
    const flat = squash(text);
    let from = 0;
    for (const line of lines) {
      const at = flat.indexOf(squash(line), from);
      if (at < 0) missed.push(`${what}: ${line.slice(0, 120)}`); else from = at + 1;
    }
  };
  // -- the glue, word for word in the game's and the core's (the core's host in place of ctx and the page's globals)
  const IMPORTS = ["import { readOffer, roadTotals } from './offer.mjs';", "import { SIZE_NAME, SIZES, TYPES, titleOf } from './templates.mjs';"];
  const PAY = ['for (const line of gigs.owed()) {', 'if (booking.has(line.id)) continue;', 'booking.add(line.id);', 'booked.then(() => { gigs.settled(line.id); }, () => {}).finally(() => booking.delete(line.id));'];
  const EVENT = ['for (const moved of gigs.event(e)) {', 'if (!moved.done) continue;', 'const g = moved.gig, title = titleOf(g);', 'book();', "?.('gig', { id: gigs.payId(g), title, size: moved.size, cents: g.cents });",
    "if (moved.size === 'L' || !", "{ title: 'Paid ' + money(g.cents), line: title, kind: 'gig', tone: 'mint', glyph: '✓', priority: moved.size === 'L' ? 2 : 1 });", '}, TYPES);'];
  const DEAL = ['const paid = SIZES.filter((size) => gigs.slot(size)?.done), sizes = gigs.deal(offerNow());', 'if (!sizes.length) return;', 'tracker.dealt(sizes.filter((size) => paid.includes(size)));'];
  const LEAVE = ['const write = () => { wroteTicks = gigs.ticks(); gigs.flush(); };', 'const leaving = () => { if (gigs.dirty() || gigs.ticks() !== wroteTicks) write(); };'];
  inOrder(index, ["import { money } from '../loops/ui.js';", ...IMPORTS, 'const WRITE_S = 2, IDLE_WRITE_S = 30;', 'const gigs = createGigs({ storage: ctx.storage ?? null, seed: newSeed() });',
    'try { totals = roadTotals(ctx.roads); } catch { totals = null; }', 'try { car = ctx.get?.().car ?? null; } catch { car = null; }',
    'return readOffer({ loops: g.__fogLoops, playground: g.__fogPlayground, album: g.__album, daily: g.__daily, progress: g.fogCityProgress, car, totals });',
    "ctx.hud?.slot?.('left', tracker.node, { order: 10 });", ...PAY, ...EVENT, ...DEAL, ...LEAVE, 'started = true;', 'book();', 'const showing = !f.state.hold && !(hud && hud.hidden);',
    'if (gigs.step(f.ticks, showing)) deal();', 'tracker.frame(f.ticks, showing);', 'if (f.t - wrote >= WRITE_S && (gigs.dirty() || (f.t - wrote >= IDLE_WRITE_S && gigs.ticks() !== wroteTicks))) { wrote = f.t; write(); }'], 'gigs/index.js');
  inOrder(mine, ["import { money, TONES } from '../../waterfront/loops/ui.js';", "import { readOffer, roadTotals } from '../../waterfront/gigs/offer.mjs';", "import { createGigs } from '../../waterfront/gigs/rules.mjs';",
    'export const GIGS = Object.freeze({ writeS: 2, idleWriteS: 30 });', 'const gigs = createGigs({ storage: host.storage ?? null, seed: host.seed ?? 1 });', 'try { totals = roadTotals(host.roads); } catch { totals = null; }',
    'try { car = host.car?.() ?? null; } catch { car = null; }', 'return readOffer({ loops: { modules: () => host.modules?.() ?? [] }, playground: host.playground ?? null, album: null, daily: null, progress: null, car, totals });',
    ...PAY, ...EVENT, ...DEAL, ...LEAVE, 'started = true;', 'book();', 'const showing = !f.state.hold;', 'if (gigs.step(f.ticks, showing)) deal();', 'tracker.frame(f.ticks, showing, Boolean(host.behind?.()));',
    'if (f.t - wrote >= GIGS.writeS && (gigs.dirty() || (f.t - wrote >= GIGS.idleWriteS && gigs.ticks() !== wroteTicks))) { wrote = f.t; write(); }',
    "node: Object.freeze({ id: 'gigs-tracker', there: () => true, has: (c) => tracker.has(c), calm: false, drawn: () => tracker.has('one') }),"], 'core/gigs-session.mjs');
  inOrder(rules, ["export const STORE_KEY = 'fog-city-gigs.v1';", 'function deal(offer = emptyOffer()) {', 'for (const size of byHand ? [\'M\', \'S\', \'L\'] : SIZES) {'], 'gigs/rules.mjs');
  inOrder(templates, ["export const SIZE_NAME = Object.freeze({ S: 'Small', M: 'Medium', L: 'Large' });", "export const TYPES = Object.freeze(['fare', 'race', 'challenge', 'postcard', 'daily', 'flow', 'street', 'district', 'relic']);",
    "T('first-fares',", "T('flow-x2', 'S', 'flow', 5000, 2, (g) => `Bank a ×${g.need} chain`,", 'export function progressText(gig) {'], 'gigs/templates.mjs');
  // -- tracker.js: its numbers, its look, when a line comes and goes; the core's the same
  const TRACK = ['if (one === i) { left = LINE_TICKS;', 'if (one < 0 || urgent) { const at = waiting.indexOf(i); if (at >= 0) waiting.splice(at, 1); showOne(i); return; }', 'if (!waiting.includes(i)) waiting.push(i);',
    'const r = rows[i], g = gigs.slot(r.size);', 'const isNew = g.n !== r.n;', 'const text = titleOf(g);', "word(r, 'New gig');", 'cue(i, false); } else word(r, \'Gig\');', 'const before = isNew ? 0 : r.have;',
    "const counted = g.done ? '+' + money(g.cents) : progressText(g);", 'const scale = g.done ? 1 : share(g);', 'if (!isNew && g.have !== before) {', 'const half = g.need / 2;',
    "if (g.done) { word(r, 'Gig done'); cue(i, true); }", "else if (before === 0 || (before < half && g.have >= half)) { word(r, 'Gig'); cue(i, false); }", 'r.n = g.n; r.have = g.have;',
    'const v = gigs.version();', 'if (v !== drawn) { drawn = v; draw(); }', 'left -= ticks;', 'if (left <= 0) { if (waiting.length) showOne(waiting.shift()); else clearOne(); }',
    'dealt(sizes) { for (const r of rows) if (sizes.includes(r.size)) r.fresh = true; },'];
  inOrder(trackerJs, ['export const LINE_TICKS = 210;', 'export const SIZE_TONE = Object.freeze({ S: TONES.blue, M: TONES.gold, L: TONES.violet });',
    '#gigs-tracker{appearance:none;display:none;width:fit-content;max-width:100%;', 'background:rgba(15,26,29,.8);color:#f8f1df;font:500 13px/1.25', '#gigs-tracker.one{display:block}',
    '#gigs-tracker .gt-line{--t:var(--size);position:relative;display:none;align-items:baseline;gap:8px;padding:3px 11px 4px 12px;overflow:hidden}',
    '#gigs-tracker .gt-line::before{content:"";position:absolute;left:0;top:4px;bottom:5px;width:3px;border-radius:0 2px 2px 0;background:var(--t)}',
    'font-size:10.5px;font-weight:700;letter-spacing:.13em;text-transform:uppercase;color:var(--t)}', '#gigs-tracker .gt-count{position:relative;flex:none;color:#d9e0dc;font-weight:600;',
    '#gigs-tracker .gt-bar{position:absolute;left:12px;right:11px;bottom:1px;height:2px;border-radius:1px;background:rgba(255,255,255,.14);overflow:hidden}', 'transition:transform .35s ease-out}',
    '#gigs-tracker .gt-line.single .gt-bar{display:none}', '#gigs-tracker .gt-line.done{--t:${TONES.mint}}', "const GLOW = [{ opacity: 0.55 }, { opacity: 0 }];", "const POP = [{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }];",
    "const RISE = [{ transform: 'translateY(7px)', opacity: 0 }, { transform: 'none', opacity: 1 }];", "glow: idle(glow, GLOW, { duration: 900, easing: 'ease-out' }),",
    "pop: still ? null : idle(count, POP, { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1.5)' }),", "rise: still ? null : idle(title, RISE, { duration: 320, easing: 'ease-out' }),",
    'one = i; left = LINE_TICKS;', 'one = -1; left = 0; waiting.length = 0;', ...TRACK.slice(0, 3), ...TRACK.slice(3), ], 'gigs/tracker.js');
  inOrder(mine, ['export const GIGS_TRACKER = Object.freeze({ tone: SIZE_TONE, done: TONES.mint, glowMs: 900, glowFrom: 0.55, popMs: 380, popScale: 1.3, popEasing: Object.freeze([0.2, 0.9, 0.3, 1.5]),',
    'riseMs: 320, riseFrom: 7, barMs: 350 });', 'one = i; left = LINE_TICKS;', 'one = -1; left = 0; waiting.length = 0;', ...TRACK], 'core/gigs-session.mjs (tracker)');
  // -- where the game runs them (career first, then the gigs), their place in the column (last; a paid line before a note)
  inOrder(loops, ["['career', attachCareer], ['gigs', attachGigs],"], 'loops/index.js');
  inOrder(front, ["{ id: 'gigs-tracker', with: 'paid', hands: true },", "{ id: 'gigs-tracker', with: 'one', offer: true },"], 'loops/front.mjs');
  inOrder(column, ["'gigs-tracker': 4 });", 'const behind = (id) => Boolean(thing(id)?.marked);', 'return Boolean(t.node.drawn ? t.node.drawn() : t.node.there()) && !t.marked;'], 'core/loops-hud.mjs');
  inOrder(playground, ['list: () => list.map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, start: { ...c.start } })),'], 'core/playground.mjs');
  // -- the drive: the gigs on its bus, store and wallet, the line's version
  inOrder(driveCore, ["import { createGigsSession } from './gigs-session.mjs';", "'gigsVersion',",
    "const loopModules = () => [career && 'career', gigs && 'gigs', flow && 'flow', loopSounds && 'sounds', requests && 'requests', bigtip && 'bigtip'].filter(Boolean);",
    'const gigs = harness || options.gigs === false ? null : createGigsSession({ storage: hintStore, seed: gigsSeed, meter: ownMeter ? walletMeter : null,', 'if (loopsHud && gigs) loopsHud.slot(gigs.node);',
    'if (!flow && !career && !notes && !requests && !bigtip && !gigs) return;', 'if (gigs) gigs.frame(f);', 'gigsVersion: gigs ? gigs.version() : 0,',
    'flowFlush: () => { if (flow) flow.flush(); if (career) career.flush(); if (requests) requests.flush(); if (gigs) gigs.flush(); },', 'gigsText: () => (gigs ? { version: gigs.version(), line: gigs.tracker() } : null),'], 'drive-core.mjs');
  inOrder(read('visionos/core/bridge.mjs'), ['gigsText: () => JSON.stringify(core.gigsText()),'], 'bridge.mjs');
  // -- the kit and the app: read when it moves, said as it comes, tracker.js's colours and lights; in the column's one place
  inOrder(kit('GigsLine.swift'), ['public static let label = "GIG"', 'public var spoken: String { ["\\(word), \\(name): \\(title)", count].filter { !$0.isEmpty }.joined(separator: ", ") }',
    'public static let ground = "#0f1a1d", groundOpacity = 0.8, text = "#f8f1df", count = "#d9e0dc", trackOpacity = 0.14', 'public static let glow = 0.9, glowFrom = 0.55', 'public static let pop = 0.38, popScale = 1.3',
    'public static let popEasing = (0.2, 0.9, 0.3, 1.5)', 'public static let rise = 0.32, riseFrom = 7.0', 'public static let bar = 0.35'], 'GigsLine.swift');
  inOrder(kit('BigTipCard.swift'), ['case none = 0, note = 1, request = 2, bigTip = 3, gigs = 4'], 'BigTipCard.swift');
  inOrder(kit('DriveFields.swift'), ['case bigtipVersion, loopsFront', 'case gigsVersion'], 'DriveFields.swift');
  inOrder(kit('DriveCore.swift'), ['decoded(GigsLineText.self, "gigsText")'], 'DriveCore.swift');
  inOrder(kit('DriveLoop.swift'), ['public var gigs: GigsLine?', 'hasGigs = core.gigsLine() != nil', 'let gigsMoved = hasGigs && Int(frame[.gigsVersion]) != gigsSeen', 'let cardsMoved = requestMoved || bigTipMoved || gigsMoved || frontMoved',
    'let gig = fresh.loopsFront == .gigs ? fresh.gigs.map {', 'if let shown = fresh.gigs, let gig, gig != saidGigs { spoken.append(DriveLoop.speech(shown.spoken)) }', 'gigsNow = core.gigsLine()?.line', 'hud.gigs = gigsNow'], 'DriveLoop.swift');
  inOrder(app('Panels.swift'), ['struct GigsLineView: View {', 'GigsLineFace(line: line, still: still).id(line.up)', '.background(Color(hex: GigsLine.Colors.ground).opacity(GigsLine.Colors.groundOpacity))', 'if line.glows > line.came.glows { playGlow() }',
    'struct GigsLineWidth: Layout {', '} else if model.hud.loopsFront == .bigTip, let tip = model.hud.bigTip {', '} else if model.hud.loopsFront == .gigs, let gig = model.hud.gigs,', 'GigsLineView(line: gig, still: model.reduceMotion)'], 'Panels.swift');
  assert.deepEqual(missed, [], 'lines of the game, the core, the kit or the app that have moved');
});
