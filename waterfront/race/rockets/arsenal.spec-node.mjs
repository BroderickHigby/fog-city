// Rockets (arsenal.mjs): firing, lock-on, hits, bursts, what a blast does, and people kept safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createArsenal, stepArsenal, fire, lockOn, blastAt, verdict, launcherHud, ROCKET, BLAST, playerBlast } from './arsenal.mjs';

const car = (key, x, z, heading = 0, extra = {}) => ({ key, x, y: 0, z, heading, speed: 0, half: { x: .95, y: .75, z: 2.3 }, mass: 1500, ...extra });
const run = (a, ctx, ticks) => { const all = { events: [], blasts: [] }; for (let i = 0; i < ticks; i++) { const r = stepArsenal(a, ctx(i)); a = r.arsenal; all.events.push(...r.events); all.blasts.push(...r.blasts); } return { a, ...all }; };

test('a rocket fired up the road hits the car ahead, which explodes', () => {
  const me = car('player', 0, 0), them = car('race:dax', .5, -50);
  const cars = [me, them];
  const { events, blasts } = run(createArsenal(), (i) => ({ dt: 1 / 60, cars, racing: true, ground: () => 0, fire: i === 0 ? { player: true } : {} }), 120);
  assert.ok(events.some((e) => e.type === 'fire' && e.by === 'player'));
  const burst = events.find((e) => e.type === 'burst');
  assert.equal(burst.on, 'race:dax');
  assert.equal(blasts.find((b) => b.key === 'race:dax').outcome, 'explode');
  assert.ok(blasts.find((b) => b.key === 'race:dax').kick.y > 5, 'it goes up');
});

test('lock-on bends the rocket toward a car a little off the nose', () => {
  const me = car('player', 0, 0), them = car('race:moss', 8, -80);
  assert.equal(lockOn(me, [me, them])?.key, 'race:moss');
  const { events } = run(createArsenal(), (i) => ({ dt: 1 / 60, cars: [me, them], racing: true, ground: () => 0, fire: i === 0 ? { player: true } : {} }), 150);
  assert.equal(events.find((e) => e.type === 'burst')?.on, 'race:moss');
});

test('the launcher holds more than three rounds (owner, 2026-12-28), spaces its launches and reloads', () => {
  const most = ROCKET.player.most;
  assert.ok(most > 3 && ROCKET.player.rounds === most, 'more than three rounds: ' + most);
  let a = createArsenal();
  const me = car('player', 0, 0);
  for (let i = 0; i < 5; i++) a = fire(a, me, [me]);
  assert.equal(launcherHud(a).rounds, most - 1, 'one launch until the gap has passed');
  for (let i = 0; i < 60 * (most * ROCKET.player.gap + 1); i++) a = stepArsenal(a, { dt: 1 / 60, cars: [me], racing: true, fire: { player: true } }).arsenal;
  assert.equal(launcherHud(a).rounds, 0);
  for (let i = 0; i < 60 * (ROCKET.player.reload + .2); i++) a = stepArsenal(a, { dt: 1 / 60, cars: [me], racing: true }).arsenal;
  assert.equal(launcherHud(a).rounds, 1);
});

test('no firing before the race is on', () => {
  const me = car('player', 0, 0);
  const r = stepArsenal(createArsenal(), { dt: 1 / 60, cars: [me], racing: false, fire: { player: true } });
  assert.equal(r.events.length, 0);
});

test('a blast: the struck car explodes, a near one flips, a far one is shoved or left alone', () => {
  const at = { x: 0, y: .7, z: 0 };
  const cars = [car('a', 0, 0), car('b', 5, 0), car('c', 8.4, 0), car('d', 30, 0)];
  const out = new Map(blastAt(at, cars, 'a').map((b) => [b.key, b]));
  assert.equal(out.get('a').outcome, 'explode');
  assert.equal(out.get('b').outcome, 'flip');
  assert.ok(!out.has('d'));
  assert.ok(out.get('b').kick.x > 0, 'thrown away from the burst');
  assert.ok(Math.hypot(out.get('b').spin.x, out.get('b').spin.z) > 1, 'it rolls');
});

test('no burst near a person: a confetti pop, and no car is moved', () => {
  const me = car('player', 0, 0), them = car('race:dax', 0, -40);
  const people = () => [{ x: 3, z: -40 }];
  const { events, blasts } = run(createArsenal(), (i) => ({ dt: 1 / 60, cars: [me, them], people, racing: true, ground: () => 0, fire: i === 0 ? { player: true } : {} }), 90);
  assert.ok(events.some((e) => e.type === 'pop'));
  assert.equal(blasts.length, 0);
});

test('rivals fire now and then at the car ahead, and the same seed plays the same', () => {
  const play = () => {
    const me = car('player', 0, -40), dax = car('race:dax', 0, 0);
    return run(createArsenal({ seed: 9 }), () => ({ dt: 1 / 60, cars: [me, dax], racing: true, ground: () => 0, rivals: ['race:dax'] }), 60 * 120).events.filter((e) => e.type === 'fire').map((e) => e.rocket + '@' + e.by);
  };
  const a = play(), b = play();
  assert.ok(a.length >= 1 && a.length <= 6, 'a few launches in 2 minutes: ' + a.length);
  assert.deepEqual(a, b);
});

test('a rival does not fire at a car behind it', () => {
  const me = car('player', 0, 40), dax = car('race:dax', 0, 0);
  const { events } = run(createArsenal({ seed: 3 }), () => ({ dt: 1 / 60, cars: [me, dax], racing: true, rivals: ['race:dax'] }), 60 * 30);
  assert.equal(events.filter((e) => e.type === 'fire').length, 0);
});

test('blast numbers stay in their rule: explode inside flip inside reach', () => {
  assert.ok(BLAST.explode < BLAST.reach);
  assert.ok(BLAST.up.explode > BLAST.up.flip);
});

test('a rocket that meets a wall bursts at the wall, so a person beyond it is judged from there', () => {
  // (a building face at z = -40.2; a tick moves the rocket nearly a yard)
  const footprint = [[-5, -50], [5, -50], [5, -40.2], [-5, -40.2]];
  const wall = { footprint, baseY: 0, topY: 20, minX: -5, maxX: 5, minZ: -50, maxZ: -40.2 };
  const world = { cells: { get: () => [wall] }, cellBoxes: { get: () => [-5, -50, 5, -40.2] } };
  const { events } = run(createArsenal(), (i) => ({ dt: 1 / 60, cars: [car('player', 0, 0)], racing: true, world, ground: () => 0, fire: i === 0 ? { player: true } : {} }), 90);
  const burst = events.find((e) => e.type === 'burst');
  assert.ok(burst && burst.z > -40.2 && burst.z < -40.1, 'burst at ' + burst?.z);
});

test('the same burst throws a heavy car slower than a light one', () => {
  const car = (mass) => blastAt({ x: 0, y: 0, z: 0 }, [{ key: 'a', x: 4, y: 0, z: 0, heading: 0, mass, half: { x: .95, y: .75, z: 2.2 } }])[0].kick;
  assert.ok(Math.abs(car(2800).y * 2 - car(1400).y) < 1e-9 && Math.abs(car(2800).x * 2 - car(1400).x) < 1e-9);
});

test('a direct hit of the player puts a rival out; a rival\'s rocket only at the second; never over a third of the field', () => {
  const hit = { key: 'race:moss', by: 'race:kit', outcome: 'explode', struck: true }, field = 23;
  assert.equal(verdict(hit, { taken: 0, out: 0, field }).outcome, 'flip');
  assert.equal(verdict(hit, { taken: 1, out: 0, field }).outcome, 'explode');
  assert.equal(verdict({ ...hit, by: 'player' }, { taken: 0, out: 0, field }).outcome, 'explode');
  assert.equal(verdict({ ...hit, by: 'player' }, { taken: 0, out: 6, field }).outcome, 'explode');
  assert.equal(verdict({ ...hit, by: 'player' }, { taken: 3, out: 7, field }).outcome, 'flip', 'seven of 23 are out');
  assert.equal(verdict({ ...hit, by: 'player', struck: false }, { taken: 3, out: 0, field }).outcome, 'flip', 'a car beside the burst drives on');
  assert.equal(verdict({ ...hit, by: 'player' }, { out: 0, field: 1 }).outcome, 'explode', 'a duel');
  const own = { key: 'player', by: 'race:kit', outcome: 'explode', struck: true };
  assert.equal(verdict(own, { field }), own);
});

test('after a blast on his car the player is spared: no rival aims at him, and they still fire at each other', () => {
  const at = (key, z) => ({ key, x: 0, y: 0, z, heading: 0, speed: 0 });
  const run = (cars, spare) => {
    let a = createArsenal({ seed: 4 }), n = 0;
    for (let i = 0; i < 60 * 240; i++) { const r = stepArsenal(a, { dt: 1 / 60, cars, racing: true, rivals: ['race:kit'], spare }); a = r.arsenal; n += r.events.filter((e) => e.type === 'fire').length; }
    return n;
  };
  assert.ok(run([at('race:kit', 40), at('player', 0)], false) > 0);
  assert.equal(run([at('race:kit', 40), at('player', 0)], true), 0);
  assert.ok(run([at('race:kit', 40), at('race:moss', 0)], true) > 0);
});

test('a car whose place or speed is no number fires no rocket, draws none and moves no other car', () => {
  const lost = [car('race:dax', NaN, NaN, NaN, { speed: NaN }), car('race:moss', 0, 40, 0, { speed: NaN })], me = car('player', 0, 0), hana = car('race:hana', 1, -45);
  const { events, blasts } = run(createArsenal({ seed: 4 }), (i) => ({ dt: 1 / 60, cars: [...lost, me, hana], racing: true, ground: () => 0, fire: i % 600 === 0 ? { player: true } : {}, rivals: ['race:dax', 'race:moss', 'race:hana'] }), 60 * 60);
  assert.ok(events.some((e) => e.type === 'burst'), 'the player still fires');
  assert.ok(events.every((e) => e.by === undefined || !lost.some((c) => c.key === e.by)), 'the lost cars do not');
  for (const b of blasts) assert.ok([b.kick.x, b.kick.y, b.kick.z, b.spin.x, b.spin.y, b.spin.z].every(Number.isFinite), JSON.stringify(b));
});

test('the player\'s own rocket, and one soon after the last that threw him, only shove his car', () => {
  const flip = { key: 'player', by: 'race:kit', outcome: 'flip', kick: { x: 6, y: 5, z: 0 }, spin: { x: 0, y: 0, z: 4 } };
  assert.equal(playerBlast(flip, false), flip);
  for (const b of [playerBlast(flip, true), playerBlast({ ...flip, by: 'player', outcome: 'explode', kick: { x: 9, y: 8, z: 0 } }, false)]) {
    assert.equal(b.outcome, 'shove');
    assert.ok(b.kick.y <= .45 * BLAST.up.flip + 1e-9 && b.kick.x > 0 && Math.abs(b.spin.z) < 4);
  }
});
