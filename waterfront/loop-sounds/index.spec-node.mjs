// The module as the loops attach it, on a pretend street audio: the game's events and flow's live chain come in,
// cues go out on the street audio's own bus. Muted or not started: spent unheard. A voice line on air: they wait.
// A hold: milestones wait, moments go. The radar pings only while it shows a band. Wave 1's race-bell stand-ins
// are absorbed while the module runs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { attachLoopSounds } from './index.js';
import { pingTicks } from './schedule.mjs';
import { addMove, createChain, resetChain } from '../flow/chain.mjs';
import { createGameEvents } from '../game-events.mjs';
import { fakeAudio } from './test-audio.mjs';

/** A game around the module: its street audio, events, flow chain, relics status, page and clock. */
function rig({ state = 'running', params = '' } = {}) {
  let ms = 50_000;
  const ac = fakeAudio({ state });
  const bus = ac.createGain();
  const page = { on: true, speaking: false, chimes: [], els: {}, looks: 0 };
  const street = {
    context: ac, output: bus,
    audible: () => page.on,
    voices: () => { page.looks++; return { speaking: page.speaking }; },
    raceChime: (cue) => { page.chimes.push(cue); },
  };
  const events = createGameEvents(() => ms);
  const chain = createChain();
  const status = { band: 0, nearest: null, distance: Infinity, live: true, picked: 0, player: null };
  const relics = { sets: 0 };
  const mods = {
    flow: { chain: () => chain },
    relics: { radar: () => status, summary: () => [{ id: 'relic-count', value: 0 }, { id: 'relic-sets', value: relics.sets }] },
  };
  const api = { module: (id) => mods[id] ?? null };
  const pulses = [];
  const pad = { frame() {}, pulse: (id) => { pulses.push(id); return true; }, info: () => ({}) };
  const audio = () => street;
  const ctx = { params: new URLSearchParams(params), audio, on: events.on, emit: events.emit, $: (id) => page.els[id] ?? null };
  const m = attachLoopSounds(ctx, { now: () => ms, loops: () => api, doc: null, pad });
  const s = { hold: false, racing: false, driving: true, onFoot: false };
  let t = 0;
  /** `n` frames of `ticks` sim ticks each (60 a second); the audio clock moves with them. */
  function step(n = 1, ticks = 1) {
    for (let i = 0; i < n; i++) {
      ms += (ticks * 1000) / 60; t += ticks / 60;
      ac.run(ac.currentTime + ticks / 60);
      m.frame({ dt: ticks / 60, ticks, t, g: {}, state: s });
    }
  }
  const played = () => m.info().played;
  const oscillators = () => ac.of('osc').length;
  return { m, ctx, audio, ac, bus, page, street, events, chain, status, relics, s, step, pulses, played, oscillators, wait: (v) => { ms += v; } };
}

test('a rank, a large gig and a whole district play their cues on the street audio\'s own bus', () => {
  const g = rig();
  g.step(2);
  g.events.emit('rank', { rank: 1, title: 'Meter Runner', xp: 60 });
  g.events.emit('gig', { id: 'g1', title: 'A gig', size: 'L', cents: 900 });
  g.events.emit('district', { district: 'Mission', percent: 100 });
  g.events.emit('street', { id: 's1', name: 'A street', district: 'Mission', metres: 120, newName: true });
  g.step(240);
  const info = g.m.info();
  assert.deepEqual([info.played.rank, info.played.gig, info.played.district], [1, 1, 1]);
  assert.equal(info.errors, 0, info.lastError);
  const ids = info.last.map((e) => e.id + e.p);
  assert.deepEqual(ids.slice().sort(), ['district1', 'gig1', 'rank0'], 'a large gig and a whole district are the fuller cues; a street is nothing');
  const cues = g.ac.of('gain').filter((n) => n.to.includes(g.bus));
  assert.equal(cues.length, 3, 'each cue is one gain into the bus');
  // (one big moment at a time: each starts once most of the one before has sounded)
  const at = info.last.map((e) => e.at);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] > 0.5, 'big moments do not pile up: ' + at.join(', '));
  assert.ok(g.oscillators() > 20);
  assert.ok(g.ac.of('osc').every((o) => o.ended), 'every voice ended by the time the cues are over');
  assert.ok(g.ac.made.filter((n) => n.kind !== 'destination' && n !== g.bus).every((n) => n.disconnected), 'and every node is let go');
});

test('the flow chain: a tick for each move, a lift when the multiplier rises, a bank, and a lost chain', () => {
  const g = rig();
  g.step(2);
  addMove(g.chain, 'near'); g.step(10);
  addMove(g.chain, 'drift'); g.step(10);
  addMove(g.chain, 'air'); g.step(10);
  // (flow banks in its own frame, before this module's: the event comes first, then the chain starts again)
  g.events.emit('flow', { points: 420, cents: 84, moves: 3, chain: 2, top: 'air', counts: { near: 1, drift: 1, air: 1 } });
  resetChain(g.chain);
  g.step(60);
  addMove(g.chain, 'near'); g.step(10);
  resetChain(g.chain); g.step(30);
  const info = g.m.info();
  assert.deepEqual(info.last.map((e) => e.id + e.p), ['tick1', 'lift2', 'tick2', 'bank2', 'tick1', 'loss1']);
  assert.deepEqual(g.pulses, ['bank'], 'a bank is felt on a pad; a tick or a loss is not');
  assert.equal(info.errors, 0, info.lastError);
});

test('muted (M, Sound off) or the sound not started yet: a cue is spent unheard, and a pad still feels it', () => {
  const muted = rig();
  muted.page.on = false;
  muted.step(2);
  muted.events.emit('rank', { rank: 2, title: 'Two', xp: 200 });
  muted.events.emit('flow', { points: 100, cents: 20, moves: 2, chain: 2, top: 'near', counts: {} });
  addMove(muted.chain, 'near');
  muted.step(120);
  let info = muted.m.info();
  assert.equal(muted.oscillators(), 0, 'not a sound');
  assert.deepEqual([info.spent.rank, info.spent.bank, info.spent.tick], [1, 1, 1]);
  assert.equal(info.played.rank + info.played.bank + info.played.tick, 0);
  assert.deepEqual(muted.pulses.slice().sort(), ['bank', 'rank']);
  // (the sound back on: the next cue is heard)
  muted.page.on = true;
  muted.events.emit('gig', { id: 'g', title: 'g', size: 'S', cents: 300 });
  muted.step(30);
  assert.equal(muted.m.info().played.gig, 1);

  const asleep = rig({ state: 'suspended' });
  asleep.step(2);
  asleep.events.emit('gig', { id: 'g', title: 'g', size: 'M', cents: 500 });
  asleep.step(30);
  info = asleep.m.info();
  assert.equal(asleep.oscillators(), 0);
  assert.equal(info.spent.gig, 1);
  assert.equal(info.context, 'suspended');
});

test('a voice line on air (Bay FM, the race caption, a recorded line): a cue waits, and goes if the line runs long', () => {
  const g = rig();
  g.step(2);
  const line = { hidden: false, isConnected: true };
  g.page.els['bayfm-line'] = line;
  g.events.emit('rank', { rank: 1, title: 'Meter Runner', xp: 60 });
  g.step(120);
  assert.equal(g.played().rank, 0, 'not over the host');
  assert.deepEqual(g.m.info().waiting, ['rank']);
  line.hidden = true;
  g.step(12);
  assert.equal(g.played().rank, 1, 'once the line is over');
  assert.equal(g.m.info().behind.lastLine, 'bayfm');
  assert.ok(g.m.info().behind.line >= 120, 'the frames it waited behind the host: ' + g.m.info().behind.line);

  g.page.els['race-caption'] = { hidden: false, isConnected: true };
  g.events.emit('gig', { id: 'g', title: 'g', size: 'S', cents: 300 });
  g.step(60);
  assert.equal(g.played().gig, 0);
  g.page.els['race-caption'].hidden = true;
  g.step(12);
  assert.equal(g.played().gig, 1);

  g.page.speaking = true; // (Dax, a street shout)
  g.events.emit('flow', { points: 100, cents: 20, moves: 2, chain: 2, top: 'near', counts: {} });
  g.step(140);
  const info = g.m.info();
  assert.equal(info.played.bank, 0);
  assert.equal(info.dropped.bank, 1, 'a bank does not wait two seconds for a line');
  assert.deepEqual(g.pulses, ['rank', 'bank'], 'but a pad felt each when it happened (the rank before the host had finished)');
  g.page.speaking = false;
  g.step(30);
  assert.equal(g.m.info().played.bank, 0, 'and it does not come back late');
  assert.equal(g.m.info().behind.lastLine, 'voice');
});

test('a hold (a race, a run, a menu): a milestone waits for its end, a moment cut by it goes unheard', () => {
  const g = rig();
  g.step(2);
  g.s.hold = true;
  g.events.emit('rank', { rank: 1, title: 'Meter Runner', xp: 60 });
  g.events.emit('flow', { points: 100, cents: 20, moves: 2, chain: 2, top: 'near', counts: {} });
  g.step(600);
  let info = g.m.info();
  assert.equal(g.oscillators(), 0);
  assert.equal(info.dropped.bank, 1);
  assert.deepEqual(info.waiting, ['rank']);
  assert.deepEqual(g.pulses, [], 'nothing is felt in a hold either');
  g.s.hold = false;
  g.step(12);
  info = g.m.info();
  assert.equal(info.played.rank, 1);
  assert.equal(info.behind.hold, 600, 'the frames the rank waited through the hold');
  assert.deepEqual(g.pulses, ['rank']);
  // (a race of the room's, or the loops' racing flag: the same)
  g.s.racing = true;
  g.events.emit('gig', { id: 'g', title: 'g', size: 'S', cents: 300 });
  g.step(60);
  assert.equal(g.m.info().played.gig, 0);
  g.s.racing = false;
  g.step(12);
  assert.equal(g.m.info().played.gig, 1);
});

test('relics: a find, a set of ten, and all fifty', () => {
  const g = rig();
  g.step(2);
  g.events.emit('relic', { id: 'r1', name: 'A relic', found: 3, total: 50 });
  g.step(60);
  g.relics.sets = 1;
  g.events.emit('relic', { id: 'r2', name: 'Another', found: 10, total: 50 });
  g.step(90);
  g.relics.sets = 5;
  g.events.emit('relic', { id: 'r3', name: 'The last', found: 50, total: 50 });
  g.step(90);
  const info = g.m.info();
  assert.deepEqual(info.last.map((e) => e.id + e.p), ['find0', 'set0', 'set1']);
  assert.deepEqual(g.pulses, ['find', 'find', 'find']);
});

test('the radar: a ping only while it shows a band, faster as the car nears, and never over a cue or a line', () => {
  const g = rig();
  g.step(2);
  g.step(300);
  assert.equal(g.played().ping, 0, 'no band, no ping');
  g.status.band = 1; g.status.distance = 280;
  g.step(600);
  const far = g.played().ping;
  assert.ok(g.page.looks <= far * 3, 'a voice line is looked for only near a ping: ' + g.page.looks + ' looks for ' + far + ' pings');
  g.status.band = 5; g.status.distance = 20;
  g.step(600);
  const near = g.played().ping - far;
  assert.ok(far >= 3 && far <= Math.ceil(600 / pingTicks(280)) + 1, 'far: ' + far);
  assert.ok(near >= 600 / pingTicks(20) - 1 && near > 3 * far, 'near: ' + near + ', far: ' + far);
  assert.ok(g.m.info().last.filter((e) => e.id === 'ping').every((e) => e.p === 1 || e.p === 5));
  // (a voice line: the radar keeps quiet)
  const before = g.played().ping;
  g.page.speaking = true;
  g.step(300);
  assert.equal(g.played().ping, before);
  g.page.speaking = false;
  // (a cue waits: no ping until it has sounded)
  g.step(60);
  const pings = g.played().ping;
  g.events.emit('rank', { rank: 1, title: 'Meter Runner', xp: 60 });
  g.step(1);
  assert.equal(g.played().rank, 1);
  g.step(50);
  assert.equal(g.played().ping, pings, 'not over the fanfare');
  g.status.band = 0;
  g.step(600);
  assert.equal(g.m.info().sincePing, null, 'the radar gone: the ping stops');
});

test('the race bells of wave 1\'s stand-ins are taken out while the module runs, and ring again once it stops', () => {
  const g = rig();
  g.step(1);
  const seen = g.ctx.audio();
  assert.notEqual(seen, g.street, 'the loops see the street audio through this module');
  assert.equal(seen.voices().speaking, false, 'with everything else as it was');
  assert.equal(seen.audible(), true);
  assert.equal(seen.context, g.ac);
  assert.equal(g.ctx.audio(), seen, 'the same face every time (nothing made in a frame)');
  seen.raceChime(2); seen.raceChime('go');
  assert.deepEqual(g.page.chimes, []);
  assert.equal(g.m.info().absorbed, 2);
  g.step(60);
  g.wait(5000); // (no frame of this module for five seconds: switched off by the loops, or the game stopped)
  g.ctx.audio().raceChime(2);
  assert.deepEqual(g.page.chimes, [2]);
  g.street.raceChime = null;
  assert.doesNotThrow(() => g.ctx.audio().raceChime('go'));
});

test('?loopSounds=off leaves the module out and the street audio as it was', () => {
  const g = rig({ params: 'loopSounds=off' });
  assert.equal(g.m, null);
  assert.equal(g.ctx.audio, g.audio);
  assert.equal(g.ctx.audio(), g.street);
});

test('idle (nothing happens, no radar): a frame makes no node and finds flow and relics once', () => {
  const g = rig();
  g.step(2);
  const made = g.ac.made.length;
  g.step(1200);
  assert.equal(g.ac.made.length, made);
  const info = g.m.info();
  assert.equal(info.chain, true);
  assert.equal(info.radar, true);
  assert.equal(info.frames, 1202);
  assert.equal(info.voices, null, 'no voices made before the first cue');
});
