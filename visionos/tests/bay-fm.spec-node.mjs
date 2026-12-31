// Bay FM's host in the drive as the web game runs it. The core (visionos/core/bay-fm.mjs) makes the
// game's radio host, city guide and voice budget with radio.js's glue mirrored; here the game's own
// radio.js (createCabRadio, loaded through vite as the game's build loads it) runs beside it on the
// same stand-in audio, with grid.js's budget and main.js's update, fed the core's car every frame and
// the same choices (the host's voice off mid-line, a pause, the other host, music under the host, the
// sound muted mid-line). What each asks of the audio, the lines they put on air and the rotation they
// keep must be the same, frame by frame. Then the rules the drive leans on: a race's start holds the
// host, a song's first bars and last bars are kept clear, and a line with no recording is a caption.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createBridge, BAY_FM_FLAGS } from '../core/bridge.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBayFm, createStandInAudio, BAY_FM } from '../core/bay-fm.mjs';
import { createVoiceBudget } from '../../waterfront/voice-budget.mjs';
import { estimateSeconds } from '../../waterfront/bay-fm/city-guide.mjs';
import guideScript from '../../waterfront/bay-fm/guide-lines.json' with { type: 'json' };
import { GO_TICK, TIMING } from '../../waterfront/race/state.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { DRIVE } from './representative-drive.mjs';
import { BAY_FM_SCRIPT, BAY_FM_REFERENCE_FILE, bridgeCall } from '../tools/export-reference.mjs';

const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
const clips = scene.audio.guideSeconds;
const drain = () => new Promise((done) => setImmediate(done));
const place = (id) => guideScript.places.find((p) => p.id === id);

/** The game's radio.js as its build serves it (import.meta.glob, ?url, JSON imports), through vite. */
async function gameRadio() {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../../waterfront/', import.meta.url)), logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
  });
  try { return await server.ssrLoadModule('/radio.js'); } finally { await server.close(); }
}

/** The page radio.js touches: its music player, the document, storage and the address. Put back by the returned function. */
function standInPage() {
  const kept = new Map(), writes = [];
  const page = {
    hidden: false, listeners: {},
    addEventListener(type, fn) { (page.listeners[type] ??= []).push(fn); },
    body: { classList: { contains: () => true } },
  };
  // (radio.js seeks its player to join the song in progress, and moves it to the next song: both are
  // handed to `asked` as the core words them)
  const players = [];
  let asked = () => {};
  class Player {
    constructor() { Object.assign(this, { paused: true, ended: false, at: 0, url: '', duration: NaN, readyState: 0, preload: '', buffered: null, listeners: {} }); players.push(this); }
    get currentTime() { return this.at; }
    set currentTime(v) { this.at = v; asked({ node: 'music', call: 'join', value: v }); }
    get src() { return this.url; }
    set src(v) { if (this.url && v !== this.url) asked({ node: 'music', call: 'next' }); this.url = v; }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    play() { this.paused = false; this.readyState = 4; for (const fn of this.listeners.playing ?? []) fn(); return Promise.resolve(); }
    pause() { this.paused = true; for (const fn of this.listeners.pause ?? []) fn(); }
  }
  const clock = { ms: 0 };
  // (since Dec 24 radio.js looks at its player once a second, phone-race/radio-watch.mjs, and wakes one that stands still in a
  // song: the page's interval runs here on the page's clock, and goes with the page, so no timer outlives the test)
  const intervals = [];
  const every = (fn, ms) => { intervals.push({ fn, ms, due: clock.ms + ms }); return intervals.length; };
  const globals = {
    Audio: Player, document: page, location: { search: '' }, performance: { now: () => clock.ms }, setInterval: every,
    localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); writes.push({ key: k, text: String(v) }); } },
  };
  const before = Object.fromEntries(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  return {
    page, writes, players, clock, asking: (fn) => { asked = fn; },
    /** Each interval runs at every whole step the page's clock has passed, as a browser runs it. */
    due() { for (const t of intervals) while (t.due <= clock.ms + 1e-9) { t.due += t.ms; t.fn(); } },
    restore() { intervals.length = 0; for (const [k, d] of Object.entries(before)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } },
  };
}

/** The script's stretches as one entry a display frame, the last running to the drive's end. */
function scriptFrames(ticks) {
  const used = BAY_FM_SCRIPT.reduce((n, s) => n + (s.held || s.frames === null ? 0 : s.frames), 0);
  return BAY_FM_SCRIPT.flatMap((s) => Array.from({ length: s.frames ?? ticks - used }, (_, i) => ({ ...s, at: s.song ? (s.songAt ?? 0) + i / 60 : 0 })));
}

test('Bay FM\'s host along the drive is the game\'s radio.js, call for call', async () => {
  const { createCabRadio } = await gameRadio();
  const calls = DRIVE.flatMap(([seconds, method, input]) => Array(Math.round(seconds * 60)).fill(bridgeCall(method, input)));
  const frames = scriptFrames(calls.length);
  const bridge = createBridge(slice);
  bridge.bayFmClips(JSON.stringify(clips));

  const page = standInPage();
  try {
    // (grid.js openRadio: the budget on the audio clock, the radio on the context, captions from onLine)
    // (today's radio.js makes the music's gain, then its step back under a street or Dax line (and a NOS
    // bang's dip) and its song's trim, then the host makes the voice's)
    const audio = createStandInAudio(clips, { gains: ['music', 'step', 'trim', 'voice'] });
    let muted = false, frame = 0, draining = false;
    const budget = createVoiceBudget({ clock: () => audio.context.currentTime });
    // (a line put on air by the load's promises comes with the next frame's answer from the core)
    const gameChanges = [];
    const radio = createCabRadio(audio.context, {}, () => {}, (line) => gameChanges.push({ frame: frame + (draining ? 1 : 0), line }), () => muted, budget);
    const [player] = page.players;
    page.asking((call) => audio.record(call));
    // (the core's first answer carries what it made at the start: held to what radio.js made)
    // (what the host asks of the audio: the song's trim is the app's player's, each song at its playlist level
    // (scene radio `level`, DriveAudio songTrim); the music's step back under a street or Dax line is not the host's)
    const hostCalls = () => audio.take().filter((c) => c.node !== 'step' && c.node !== 'trim');
    let gameCalls = hostCalls();
    const coreChanges = [], coreStores = [], joins = [];
    let tick = 0, was = { voice: true, music: false, muted: false, host: 'a' }, lastLine = 'null';
    for (frame = 0; frame < frames.length; frame++) {
      const s = frames[frame], has = (bit) => Boolean(s.flags & bit);
      // -- the core, through the bridge as the app calls it (JavaScriptCore runs the promises after each call)
      if (!s.held) { bridge.tick(...calls[tick++]); await drain(); }
      const text = bridge.bayFm(1 / 60, s.flags, s.at, s.song ?? 0, s.host);
      await drain();
      const out = text ? JSON.parse(text) : { calls: [] };
      joins.push(...out.calls.filter((c) => c.call === 'join' || c.call === 'next').map((c) => ({ frame, ...c })));
      if (text && JSON.stringify(out.line) !== lastLine) { coreChanges.push({ frame, line: out.line }); lastLine = JSON.stringify(out.line); }
      for (const e of JSON.parse(bridge.events())) if (e.type === 'store' && e.key === BAY_FM.cursorKey) coreStores.push(e.text);
      // -- the game's radio, as the player's choices reach it and main.js's frame updates it
      audio.advance(1 / 60, has(BAY_FM_FLAGS.running));
      page.clock.ms += (1 / 60) * 1000;
      const now = { voice: has(BAY_FM_FLAGS.voice), music: has(BAY_FM_FLAGS.music), muted: has(BAY_FM_FLAGS.muted), host: s.host };
      if (now.host !== was.host) radio.setHost(now.host);
      if (now.voice !== was.voice) radio.toggleHost();
      if (now.music !== was.music) radio.toggle();
      // (main.js: `if (muted) { radio?.cancelBreak(); ... }`)
      if (now.muted && !was.muted) { muted = true; radio.cancelBreak(); }
      if (!now.muted) muted = false;
      was = now;
      if (now.music) { player.at = s.at; player.duration = s.song; }
      // (the page's intervals once the player's song has gone on: radio.js's stall watcher sees a song that moves)
      page.due();
      audio.endSources();
      const car = bridge.core.frame();
      audio.fetching(() => radio.update({ x: car.x, z: car.z, driving: true, weather: 'clear' }));
      gameCalls = gameCalls.concat(hostCalls());
      assert.deepEqual(out.calls, gameCalls, `frame ${frame}: what the host asked of the audio`);
      draining = true;
      await drain();
      draining = false;
      gameCalls = hostCalls();
    }
    assert.equal(tick, calls.length);
    assert.deepEqual(coreChanges, gameChanges, 'the lines put on air and taken off, frame by frame');
    // (the music off at 166 s with the song 40 s in, on again 25 s later: the station's song 65 s in)
    assert.deepEqual(joins.map((j) => [j.call, Math.round(j.value)]), [['join', 65]], 'the music back on joins the song in progress');
    assert.deepEqual(coreStores, page.writes.filter((w) => w.key === BAY_FM.cursorKey).map((w) => w.text), 'the general rotation kept as the game keeps it');
    // (the script timed for today's quicker cab: the Ferry Building's line cut by the voice off, the other host's Alcatraz line cut by
    // the sound muted, Fort Mason's to its end)
    assert.deepEqual(coreChanges.filter((c) => c.line).map((c) => `${c.line.host}/${c.line.id}`), ['a/ferry-building', 'b/alcatraz-view', 'b/fort-mason'], 'the lines this drive puts on air');
    const reference = JSON.parse(readFileSync(BAY_FM_REFERENCE_FILE, 'utf8'));
    assert.deepEqual(reference.outputs.filter((o) => o.line).map((o) => o.line.id), ['ferry-building', 'alcatraz-view', 'fort-mason'], 'the Swift replay\'s reference has the same lines');
    const cut = reference.outputs.flatMap((o) => o.calls.map((c) => `${c.node} ${c.call}`));
    assert.ok(cut.includes('voice cancel') && cut.includes('source stop'), 'the reference cuts a line by the voice off (a fade) and one by the sound muted (at once)');
  } finally { page.restore(); }
});

/** A core's Bay FM frame by frame, JavaScriptCore's promises run after each: [the frame, its calls] for frames with any. */
async function radioFrames(core, n, { tick = null, input = {} } = {}) {
  const asked = [];
  for (let frame = 0; frame < n; frame++) {
    if (tick) tick(frame);
    const calls = core.bayFm({ dt: 1 / 60, running: true, on: { voice: true }, music: {}, host: 'a', ...(typeof input === 'function' ? input(frame) : input) }, clips);
    await drain();
    if (calls.length) asked.push([frame, calls]);
  }
  return asked;
}
const starts = (asked) => asked.flatMap(([frame, calls]) => calls.filter((c) => c.node === 'source' && c.call === 'start').map((c) => ({ frame, ...c })));

test('a race\'s start holds the host until seven seconds after Go, as main.js and race/index.js have it', async () => {
  const core = createDriveCore(slice, {});
  core.startRace({ rivals: 3, seed: 7 });
  // (race/state.mjs starts the countdown with its clock at TIMING.countIn: Go comes GO_TICK - countIn ticks in)
  const hold = GO_TICK - TIMING.countIn + 7 * 60;
  const asked = await radioFrames(core, hold + 120, { tick: () => core.stepRaceDriver({}) });
  const [first] = starts(asked);
  assert.ok(first, 'a line once the start is over');
  assert.ok(first.frame >= hold - 1 && first.frame < hold + 60, `the first line ${first.frame} ticks in, the start held for ${hold}`);
  assert.equal(first.clip.id, 'ferry-building', 'the start\'s own place');
  // (a free drive from the same spot is talked to at once)
  const free = createDriveCore(slice, {});
  const [now] = starts(await radioFrames(free, 30, { tick: () => free.stepAssist({ cruise: 0 }) }));
  assert.ok(now && now.frame <= 2, 'the free drive\'s first line starts in its first frames');
});

test('with Bay FM\'s music on, a line waits for a song\'s first bars and keeps clear of its last', async () => {
  const fb = place('ferry-building'), seconds = clips.a['ferry-building'];
  const car = { x: fb.x, z: fb.z };
  const run = async (at, length) => {
    const bay = createBayFm({ seconds: clips, store: null });
    for (let f = 0; f < 90; f++) {
      const calls = bay.frame({ dt: 1 / 60, car, on: { voice: true, music: true }, music: { playing: true, at: at + f / 60, length } });
      await drain();
      const start = calls.find((c) => c.call === 'start');
      if (start) return { frame: f, at: at + f / 60 };
    }
    return null;
  };
  // (radio-host.mjs eligible: not before the song's first .65 s, nor where the line would run into its last 3 s)
  const early = await run(0, 180);
  assert.ok(early && early.at >= 0.65 && early.at < 0.65 + 0.4, `the line waits for the lead-in (${early?.at})`);
  assert.equal(await run(180 - seconds - 3 + 0.05, 180), null, 'no line that would run into the last bars');
  assert.ok(await run(180 - seconds - 3 - 2, 180), 'a line that ends before them');
  // (music on but paused: nothing)
  const bay = createBayFm({ seconds: clips, store: null });
  for (let f = 0; f < 60; f++) { assert.deepEqual(bay.frame({ dt: 1 / 60, car, on: { voice: true, music: true }, music: { playing: false, at: 10, length: 180 } }).filter((c) => c.call === 'start'), []); await drain(); }
});

test('a line with no recording is a caption for its spoken length, and a kept rotation carries on', async () => {
  const kept = new Map([[BAY_FM.cursorKey, '2']]);
  const store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const bay = createBayFm({ seconds: {}, store });
  assert.equal(bay.status().generalCursor, 2, 'the rotation starts where the device left it');
  const fb = place('ferry-building'), car = { x: fb.x, z: fb.z };
  let on = null, off = null;
  for (let f = 0; f < 60 * 40 && off === null; f++) {
    const calls = bay.frame({ dt: 1 / 60, car, on: { voice: true } });
    await drain();
    assert.ok(!calls.some((c) => c.node === 'source'), 'no recording is played');
    if (!on && bay.line) on = { frame: f, line: bay.line, caption: bay.caption() };
    if (on && !bay.line) off = f;
  }
  assert.equal(on.line.source, 'caption');
  assert.equal(on.line.seconds, estimateSeconds(fb.text));
  assert.deepEqual(on.caption, { title: 'BAY FM · FERRY BUILDING', text: fb.text });
  assert.ok(Math.abs((off - on.frame) / 60 - on.line.seconds) < 0.05, `on air ${(off - on.frame) / 60} s for ${on.line.seconds} s`);
  assert.equal(kept.get(BAY_FM.cursorKey), '2', 'the rotation is kept as the host goes');
});

test('the host\'s voice off, or all the game\'s voices off, cuts a line with the game\'s fade; the sound muted cuts it at once', async () => {
  const fb = place('ferry-building'), car = { x: fb.x, z: fb.z };
  // (voices: the game's one switch for every spoken line, voices/switch.mjs; radio.js `onVoicesChange((on) => { if (!on) host.cancel(true); })`,
  // the same fade as the host's own voice off, toggleHost's `host.cancel(true)`)
  for (const [on, fade] of [[{ voice: false }, true], [{ voice: true, voices: false }, true], [{ voice: true, muted: true }, false], [{ voice: true, hidden: true }, false]]) {
    const bay = createBayFm({ seconds: clips, store: null });
    for (let f = 0; f < 30; f++) { bay.frame({ dt: 1 / 60, car, on: { voice: true } }); await drain(); }
    assert.equal(bay.status().speaking, 'ferry-building');
    const calls = bay.frame({ dt: 1 / 60, car, on });
    const t = bay.status().clock, stop = calls.find((c) => c.call === 'stop');
    assert.equal(bay.line, null, 'the caption goes');
    if (fade) {
      assert.deepEqual(calls.filter((c) => c.node === 'voice'), [
        { node: 'voice', call: 'cancel', at: t }, { node: 'voice', call: 'target', value: 0, at: t, tau: 0.15 },
        { node: 'voice', call: 'set', value: 0.63, at: t + 0.6 + 0.05 }]);
      assert.equal(stop.at, t + 0.6);
    } else {
      assert.equal(calls.filter((c) => c.node === 'voice').length, 0);
      assert.equal(stop.at, t);
    }
    for (let f = 0; f < 600; f++) { assert.ok(!bay.frame({ dt: 1 / 60, car, on }).some((c) => c.call === 'start'), 'nothing new while it is off'); await drain(); }
  }
});

test('the music back on after its song would have ended moves to the next song, as bay-fm/live.mjs has it', () => {
  const car = { x: 2000, z: 2000 };
  const bay = createBayFm({ seconds: clips, store: null });
  const frame = (music, at) => bay.frame({ dt: 1 / 60, car, on: { voice: true, music }, music: { playing: music, at, length: 120 } });
  const asked = (calls) => calls.filter((c) => c.call === 'join' || c.call === 'next').map((c) => [c.call, c.value]);
  // (a first time on joins nothing: the song plays where the app has it)
  assert.deepEqual(asked(frame(true, 100)), []);
  for (let f = 1; f < 60; f++) frame(true, 100 + f / 60);
  // (off with the song at 101 s of 120 for 10 s: back in the same song at 111 s)
  for (let f = 0; f < 600; f++) frame(false, 0);
  const back = asked(frame(true, 0));
  assert.equal(back.length, 1);
  assert.equal(back[0][0], 'join');
  assert.ok(Math.abs(back[0][1] - (100 + 59 / 60 + 10)) < 1e-9, `joined at ${back[0][1]}`);
  // (off at 111 s for 7 s: the song would end in its last 3 s, so the next song)
  for (let f = 0; f < 60; f++) frame(true, 111 + f / 60);
  for (let f = 0; f < 420; f++) frame(false, 0);
  assert.deepEqual(asked(frame(true, 0)), [['next', undefined]]);
});

test('a drive starts Bay FM on the game\'s own pick of a first song, each song at its trim', async () => {
  // (the app asks the bridge, which runs the game's first-song.mjs; the device keeps the title under the game's key)
  const { firstSong } = await import('../../waterfront/bay-fm/first-song.mjs');
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const titles = slice.audio.bayFm.playlist.map((t) => t.title);
  const bridge = createBridge(JSON.stringify(slice));
  let seed = 20261229;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 400; i++) {
    const last = i % 5 === 0 ? null : titles[Math.floor(random() * titles.length)], r = random();
    const kept = new Map(last === null ? [] : [['bayFmFirstSong', last]]);
    const game = firstSong(titles, { random: () => r, storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
    assert.equal(bridge.firstSong(titles, last ?? '', r), game, `last ${last}, random ${r}`);
    if (last !== null) assert.notEqual(titles[game], last, 'never the last visit\'s first song');
  }
  // the reference the kit replays holds the same picks
  const ref = JSON.parse(readFileSync(BAY_FM_REFERENCE_FILE, 'utf8'));
  assert.deepEqual(ref.titles, titles);
  for (const { last, r, index } of ref.firstSongs) assert.equal(bridge.firstSong(titles, last ?? '', r), index);
  // each song at its trim (radio.js `trim.gain.value = broadcasts[index][2] ?? 1`), in the slice and the scene
  const levels = Object.fromEntries(slice.audio.bayFm.playlist.map((t) => [t.title, t.level]));
  assert.equal(levels['All I Want Is Tonight · Broderick Higby'], 0.76);
  assert.equal(levels['Love is the Funk · reiswerk feat. Duco'], 1.15);
  assert.equal(levels['Foolish Game · Attic Ella feat. snowflake'], 0.88);
  assert.equal(Object.values(levels).filter((l) => l === 1).length, titles.length - 3);
  assert.deepEqual(scene.audio.radio.map((t) => [t.title, t.level]), slice.audio.bayFm.playlist.map((t) => [t.title, t.level]));
});
