// Long sessions: 45 to 60 minutes of game time in one page, as a player plays an evening, and what the page's
// memory does meanwhile. Every two game minutes a probe forces a garbage collection (Chromium's DevTools
// protocol) and writes down the heap that is left, the browser's memory on this machine, the game's
// geometry, texture and tile counts and the counts of long.page.js (WebGL objects, listeners, timers).
// V8's sampling heap profiler runs the whole time: at each phase the report keeps the code that made the
// objects that are still alive, so a count that only grows has its cause beside it.
//
// long-mix   the opening race, the Marina pickup and a fare shift, "Race Dax" from the menu, Ride along from
//            the menu, on foot for a while, the menu open and closed, more fares, Ride along to the end.
// long-ride  Ride along for the whole session (the game's own driver: many streets, no bot driving faults).
//
// Both are on request (`onRequest`): a run plays them only when --scenario names them. One run takes up to
// 130 minutes of real time, more than a machine of the nightly workflow has (120 minutes for all its runs).
//   node scripts/qa/waterfront/playthrough/run.mjs --url ... --scenario long-mix --seed 1
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { HAND } from '../bot-core.mjs';
import { START_RACE, StepFailed } from '../session.mjs';
import { answerCard, driveFare } from './fares.mjs';

const PAGE = new URL('../long.page.js', import.meta.url);
// LONG_SCALE=0.1 shortens every phase (a quick check of the scenario itself, not a long session).
const SCALE = Number(process.env.LONG_SCALE ?? 1) || 1;
const EVERY = 120 * SCALE; // game seconds between probes
const MB = 1048576;

/** Browser processes on this machine (one browser runs at a time: all of them are this run's). */
function browserMemory() {
  try {
    const out = execFileSync('ps', ['-eo', 'rss=,args='], { encoding: 'utf8', maxBuffer: 1 << 24 });
    let total = 0, renderer = 0, gpu = 0;
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(.*)$/);
      if (!m || !/chrom/i.test(m[2]) || /node|playwright.*cli/.test(m[2].split(' ')[0])) continue;
      const kb = Number(m[1]);
      total += kb;
      if (/--type=renderer/.test(m[2])) renderer = Math.max(renderer, kb);
      if (/--type=gpu-process/.test(m[2])) gpu += kb;
    }
    return { rssMB: Math.round(total / 1024), rendererMB: Math.round(renderer / 1024), gpuMB: Math.round(gpu / 1024) };
  } catch { return null; }
}

/** The sampling heap profile as its top allocation sites (live objects only), by function and by file. */
function topSites(profile, n = 25) {
  const byFn = new Map(), byFile = new Map();
  const walk = (node) => {
    const f = node.callFrame, size = node.selfSize ?? 0;
    if (size) {
      const file = (f.url || '(native)').replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '');
      const key = `${f.functionName || '(anonymous)'} ${file}:${f.lineNumber + 1}`;
      byFn.set(key, (byFn.get(key) ?? 0) + size);
      byFile.set(file, (byFile.get(file) ?? 0) + size);
    }
    for (const c of node.children ?? []) walk(c);
  };
  walk(profile.head);
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, +(v / MB).toFixed(1)]);
  return { totalMB: +([...byFile.values()].reduce((a, b) => a + b, 0) / MB).toFixed(1), byFunction: top(byFn), byFile: top(byFile) };
}

/** The probe: a CDP session on the page, a garbage collection and a sample every EVERY game seconds. */
async function startProbe(s) {
  const cdp = await s.page.context().newCDPSession(s.page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 262144 });
  const tracking = await s.eval(() => window.__pt.trackThree?.() ?? false).catch(() => false);
  s.log('three.js census', tracking ? 'on' : 'off');
  const probe = { cdp, samples: [], sites: [], next: 0, busy: null, stopped: false, phase: 'start', lastClock: null };
  probe.sample = async (label = null) => {
    if (probe.busy) await probe.busy.catch(() => {});
    probe.busy = (async () => {
      const t0 = Date.now();
      await cdp.send('HeapProfiler.collectGarbage');
      const heap = await cdp.send('Runtime.getHeapUsage');
      const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
      const v = await s.view();
      const clock = v.clock, prev = probe.lastClock;
      // (real seconds of frame-making for each game second since the last sample: frames that get slower show here)
      const pace = prev && clock.simSeconds > prev.simSeconds ? +((clock.realSeconds - prev.realSeconds) / (clock.simSeconds - prev.simSeconds)).toFixed(3) : null;
      probe.lastClock = clock;
      const sample = {
        t: v.t, phase: probe.phase, label, mode: v.mode, at: { x: Math.round(v.car.x), z: Math.round(v.car.z) },
        heapMB: Math.round(heap.usedSize / MB), heapTotalMB: Math.round(heap.totalSize / MB), heapLimitMB: v.memory.heapLimitMB,
        listenersCdp: metrics.JSEventListeners, nodes: metrics.Nodes, documents: metrics.Documents, frames: metrics.Frames,
        geometries: v.memory.geometries, textures: v.memory.textures, tiles: v.memory.tiles, pace,
        long: v.extra.long, browser: browserMemory(), gcSeconds: +((Date.now() - t0) / 1000).toFixed(1),
      };
      probe.samples.push(sample);
      // (each sample also on disk at once: a run that is stopped keeps what it measured)
      try { mkdirSync(s.o.out, { recursive: true }); appendFileSync(path.join(s.o.out, `${s.o.name}-memory.jsonl`), JSON.stringify(sample) + '\n'); } catch { /* no output directory */ }
      s.log(`probe ${label ?? ''} game ${Math.round(v.t)} s: heap ${sample.heapMB} MB (after GC), geometries ${sample.geometries}, textures ${sample.textures}, tiles ${sample.tiles}, gl textures ${sample.long?.gl?.textures}, buffers ${sample.long?.gl?.buffers}, listeners ${sample.listenersCdp}, rss ${sample.browser?.rssMB} MB, pace ${pace}`);
      if (label) {
        const { profile } = await cdp.send('HeapProfiler.getSamplingProfile');
        const census = await s.eval(() => window.__pt.threeCensus?.() ?? null).catch((e) => ({ error: String(e.message ?? e) }));
        probe.sites.push({ t: v.t, label, ...topSites(profile), three: census });
        try { appendFileSync(path.join(s.o.out, `${s.o.name}-sites.jsonl`), JSON.stringify(probe.sites.at(-1)) + '\n'); } catch { /* no output directory */ }
        if (census?.geometries) s.log(`census: ${census.geometries.alive} geometries alive (${census.geometries.orphans} in no drawn scene), ${census.textures.alive} textures (${census.textures.orphans} in none)`);
      }
      return sample;
    })();
    return probe.busy;
  };
  // (between steps: a sample when EVERY game seconds have passed since the last)
  probe.timer = setInterval(() => {
    if (probe.stopped || probe.busyNow || !s.last?.ready) return;
    if (s.last.t < probe.next) return;
    probe.next = s.last.t + EVERY;
    probe.busyNow = true;
    probe.sample().catch((e) => probe.failed(e)).finally(() => { probe.busyNow = false; });
  }, 3000);
  probe.failures = 0; probe.lastError = null;
  probe.failed = (e) => { probe.failures++; probe.lastError = String(e?.message ?? e).split('\n')[0]; s.log('probe failed', probe.lastError); };
  probe.stop = async () => { probe.stopped = true; clearInterval(probe.timer); if (probe.busy) await probe.busy.catch(() => {}); };
  return probe;
}

/** What the samples say: growth from the first sample after the city settled to the last, and the worst numbers. */
export function memorySummary(samples) {
  const ok = samples.filter((x) => Number.isFinite(x.heapMB));
  if (ok.length < 2) return { samples: ok.length };
  const first = ok[Math.min(1, ok.length - 1)], last = ok.at(-1);
  const minutes = (last.t - first.t) / 60 || 1;
  const grow = (k, get = (x) => x[k]) => ({ from: get(first), to: get(last), max: Math.max(...ok.map((x) => get(x) ?? -Infinity)), perTenMinutes: get(first) == null || get(last) == null ? null : +((get(last) - get(first)) / minutes * 10).toFixed(1) });
  // (counts that rose at every sample but at most one: they only grow)
  const monotone = (get) => { let ups = 0, downs = 0; for (let k = 1; k < ok.length; k++) { const d = (get(ok[k]) ?? 0) - (get(ok[k - 1]) ?? 0); if (d > 0) ups++; else if (d < 0) downs++; } return { ups, downs }; };
  const keys = {
    heapMB: (x) => x.heapMB, geometries: (x) => x.geometries, textures: (x) => x.textures, tiles: (x) => x.tiles,
    glTextures: (x) => x.long?.gl?.textures, glBuffers: (x) => x.long?.gl?.buffers, glPrograms: (x) => x.long?.gl?.programs, glVaos: (x) => x.long?.gl?.vaos,
    listeners: (x) => x.listenersCdp, domNodes: (x) => x.nodes, intervals: (x) => x.long?.intervals, timeouts: (x) => x.long?.timeouts, blobUrls: (x) => x.long?.blobUrls,
    bitmapsOpen: (x) => x.long?.bitmapsOpen, workers: (x) => x.long?.workers, rssMB: (x) => x.browser?.rssMB, pace: (x) => x.pace,
  };
  const out = { samples: ok.length, fromT: first.t, toT: last.t, heapLimitMB: last.heapLimitMB };
  for (const [k, get] of Object.entries(keys)) out[k] = { ...grow(k, get), ...monotone(get) };
  return out;
}

/**
 * Why the session's memory fails, or null. A probe that measured too little fails too (a run with no
 * samples must not pass): at least half the samples that `played` game seconds should give.
 */
export function memoryVerdict(summary, { crashed = false, played = 0, failures = 0, error = null, every = EVERY } = {}) {
  if (crashed) return 'The tab crashed during the session';
  const wanted = Math.max(2, Math.floor(played / every / 2));
  if (!(summary.samples >= wanted) || !summary.heapMB) return `The memory probe took ${summary.samples ?? 0} samples, fewer than ${wanted} for ${Math.round(played)} s of play (${failures} failed${error ? ': ' + error : ''})`;
  const limit = summary.heapLimitMB ?? 4096;
  if (summary.heapMB.max > .85 * limit) return `The heap after a garbage collection came to ${summary.heapMB.max} MB of the ${limit} MB limit`;
  return null;
}

async function closeMenuIfOpen(s) { if ((await s.view()).menuOpen) await s.key('Escape'); }
async function openMenu(s) { if (!(await s.view()).menuOpen) await s.key('Escape'); await s.until('the menu', (v) => v.menuOpen, { sim: 5, wall: 30 }); }

/** Ride along from the menu for `seconds` of game time (or until game time `untilT`), then take the wheel. */
async function rideAlong(s, seconds, label) {
  await s.step(`${label}: Ride along from the menu`, async () => {
    // (the pad at rest first: a held brake or gas takes the wheel straight back from the game's driver)
    await s.goal({ kind: 'idle' });
    if (s.last?.mode !== 'intro') await s.pass(1); // (no game time passes on the start menu)
    const v0 = await s.view();
    if (v0.mode === 'intro') {
      if (!(await s.click('#tour', { must: false }))) { await s.click('.mc-more-btn'); await s.click('#tour'); }
    } else {
      for (let k = 0; k < 3; k++) {
        await openMenu(s); await s.click('#ride'); await closeMenuIfOpen(s);
        const v = await s.until('the ride to start', (v) => v.mode === 'tour', { sim: 6, wall: 60 }).catch(() => s.last);
        if (v.mode === 'tour') break;
        s.log('ride along did not start', JSON.stringify({ race: v.race, sticky: v.sticky, fare: v.fare.phase, rider: v.fare.passenger, bot: v.bot?.input }));
      }
    }
    await s.goal({ kind: 'idle' });
    const v1 = await s.until('the ride to start', (v) => v.mode === 'tour', { sim: 60, wall: 240,
      fail: (v) => (v.race.phase !== 'idle' && v.race.phase !== 'result' ? null : null) }).catch(async (e) => {
      const ui = await s.eval(() => ({ ride: document.getElementById('ride')?.textContent, rideDisabled: document.getElementById('ride')?.disabled, notice: document.getElementById('notice')?.textContent }));
      throw new StepFailed(e.message, { ...e.detail, ui, race: s.last.race.phase, fare: s.last.fare.phase });
    });
    const r0 = v1.earnings.rides;
    // (the shift's card comes up during the ride too, and holds the taxi until it is answered: a player who
    // watches presses "Drive free" to ride on, as fares.mjs does after a shift)
    let cards = 0, closing = false;
    const v = await s.until(`${Math.round(seconds / 60)} minutes of ride along`, (v) => v.t >= v1.t + seconds || v.mode !== 'tour', { sim: seconds + 30, every: 1000,
      fail: (v) => {
        if (v.sticky?.card === 'sticky-shift-card' && !closing) {
          closing = true; cards++;
          s.eval(() => globalThis.__sticky.click('Drive free')).catch(() => {}).finally(() => { closing = false; });
        }
        return null;
      } });
    if (v.mode !== 'tour') throw new StepFailed(`The ride ended by itself after ${Math.round(v.t - v1.t)} s (mode "${v.mode}")`);
    // (a shift that ends during the ride can also say its total in a short note, with no card to answer)
    return { seconds: Math.round(v.t - v1.t), rides: v.earnings.rides - r0, rescues: v.sticky?.stalls ?? null, shiftCards: cards, shiftNotes: (v.sticky?.total?.n ?? 0) - (v1.sticky?.total?.n ?? 0) };
  });
  await s.step(`${label}: take the wheel`, async () => {
    await s.goal({ kind: 'route' });
    await s.until('the player to drive', (v) => v.mode === 'driver', { sim: 20 });
    await s.goal({ kind: 'brake' });
    await s.pass(3);
  });
}

/** Fares one after the other until game time `untilT` (the shift's card, when it comes, is closed with "Drive free"). */
async function fares(s, untilT, label) {
  let n = 0, paid = 0, lost = 0;
  while (s.last.t < untilT && lost < 3) {
    n++;
    if (await driveFare(s, `${label}${n}`)) paid++; else { lost++; await recover(s); }
    const v = await s.view();
    if (v.sticky?.card) await shiftCard(s, label);
  }
  return { fares: n, paid, lost };
}

async function shiftCard(s, label) {
  await s.step(`${label}: close the shift card`, async () => {
    await s.goal({ kind: 'brake' });
    const v = await s.until('the shift card', (v) => v.sticky?.card === 'sticky-shift-card' || !v.sticky?.card, { sim: 30 });
    if (v.sticky?.card === 'sticky-shift-card') await answerCard(s);
  });
}

/** After a failed step: no menu, no goal, the car on its route (R as a player presses it when lost). */
async function recover(s) {
  try {
    await closeMenuIfOpen(s);
    await s.goal({ kind: 'brake' });
    const v = await s.view();
    if (v.onFoot) return;
    await s.key('r');
    await s.pass(4);
  } catch { /* the next step says what is wrong */ }
}

async function raceDax(s, label) {
  return s.step(`${label}: "Race Dax" from the menu`, async () => {
    await s.goal({ kind: 'brake' });
    await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .5, { sim: 20 });
    // (a booked fare blocks a race: a player cancels it in the menu first)
    await s.until('the rider to be out', (v) => !['boarded', 'exiting', 'alighting'].includes(v.fare.passenger), { sim: 40 });
    await openMenu(s);
    const fareText = await s.eval(() => document.getElementById('fare')?.textContent ?? '');
    if (/cancel/i.test(fareText)) { await s.click('#fare'); await closeMenuIfOpen(s); await s.pass(1); await openMenu(s); }
    await s.click('#race-dax');
    await closeMenuIfOpen(s);
    const offered = await s.until('the offer', (v) => v.race.phase !== 'idle', { sim: 10 }).catch((e) => {
      throw new StepFailed(e.message, { ...e.detail, fare: s.last.fare, fareText, mode: s.last.mode, onFoot: Boolean(s.last.onFoot) });
    });
    if (offered.race.phase === 'offered') {
      await s.pass(1.5);
      await s.tap(HAND.horn, 10); // (the horn says yes)
    }
    await s.goal({ kind: 'race', launch: true });
    const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 120, wall: 400 });
    const v = await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase), { sim: 900, progress: (v) => v.race.s, stall: 75 });
    const end = await s.until('the race to end', (v) => v.race.phase === 'idle', { sim: 40 });
    await s.goal({ kind: 'brake' });
    return { course: go.race.course, seconds: +v.race.seconds.toFixed(1), winner: end.race.winner, how: end.race.how };
  });
}

async function onFoot(s, seconds, label) {
  await s.step(`${label}: get out and walk`, async () => {
    await s.goal({ kind: 'brake' });
    await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 });
    await s.key('f');
    const v0 = await s.until('the walker', (v) => v.onFoot, { sim: 10 });
    const taxi = { x: v0.car.x, z: v0.car.z };
    // (along the street the taxi stands on, on its pavement, out and back)
    const w = await s.eval((at) => { const g = window.__waterfront, r = g.routeAt(at); return { width: r.width ?? 10 }; }, v0.route.s);
    const side = (w.width / 2) + 1.8;
    const points = [];
    for (let d = 20; d <= 200; d += 20) points.push(await s.eval(([at, off]) => { const p = window.__waterfront.routeAt(at, off); return { x: p.x, z: p.z }; }, [v0.route.s + d, side]));
    const t0 = v0.t;
    let walked = 0, last = v0.onFoot;
    for (let k = 0; s.last.t < t0 + seconds; k++) {
      const to = points[k % points.length];
      await s.goal({ kind: 'walk', to, run: k % 3 === 0, within: 2 });
      const v = await s.until('the walker to get there', (v) => !v.onFoot || Math.hypot(v.onFoot.x - to.x, v.onFoot.z - to.z) < 2.5, { sim: 40 }).catch(() => s.last);
      if (!v.onFoot) throw new StepFailed('The walker is gone');
      walked += Math.hypot(v.onFoot.x - last.x, v.onFoot.z - last.z); last = v.onFoot;
      if (k % points.length === points.length - 1) points.reverse();
    }
    // (to the driver's door: 1.7 m left of the taxi's middle)
    const h = v0.car.heading, door = { x: taxi.x - Math.cos(h) * 1.7, z: taxi.z - Math.sin(h) * 1.7 };
    await s.goal({ kind: 'walk', to: door, within: .8 });
    const at = await s.until('the walker at the taxi door', (v) => Math.hypot(v.onFoot.x - door.x, v.onFoot.z - door.z) < 1, { sim: 150 }).catch(() => s.last);
    return { seconds: Math.round(s.last.t - t0), metres: Math.round(walked), doorDistance: +Math.hypot(at.onFoot.x - door.x, at.onFoot.z - door.z).toFixed(1) };
  });
  await s.step(`${label}: back in the taxi`, async () => {
    // (one press: the walker goes round to the door and gets in; a second press during that walk calls it off)
    await s.goal({ kind: 'idle' });
    await s.pass(1);
    for (let k = 0; k < 3 && s.last.onFoot; k++) {
      await s.key('f');
      await s.until('the driver seat', (v) => !v.onFoot, { sim: 30 }).catch(() => null);
    }
    if (s.last.onFoot) {
      const prompt = await s.eval(() => ({ walk: document.getElementById('walk')?.textContent, hint: document.getElementById('act-hint')?.textContent ?? null }));
      throw new StepFailed('F at the taxi did not put the walker back in it', { walker: s.last.onFoot, car: { x: s.last.car.x, z: s.last.car.z }, prompt });
    }
    await s.goal({ kind: 'brake' });
  });
}

async function menuPause(s, seconds, label) {
  return s.step(`${label}: the menu open and closed`, async () => {
    await openMenu(s);
    const real = Date.now();
    await new Promise((r) => setTimeout(r, seconds * 1000));
    await s.key('Escape');
    const v = await s.until('the menu to close', (v) => !v.menuOpen, { sim: 5, wall: 30 });
    return { realSeconds: Math.round((Date.now() - real) / 1000), mode: v.mode };
  });
}

function longScenario({ id, title, minutes, query, play }) {
  return {
    id, title, query, minutes, page: PAGE, onRequest: true,
    async run(s) {
      const open = await s.step('Open the game', async () => {
        const v = await s.boot(query);
        return { bootSeconds: s.bootSeconds, mode: v.mode, heapLimitMB: v.memory.heapLimitMB };
      });
      if (!open.ok) return;
      const probe = await startProbe(s);
      const phase = async (name, fn) => { probe.phase = name; await probe.sample(`${name}: start`).catch((e) => probe.failed(e)); try { await fn(); } catch (e) { s.log('phase error', name, String(e.message ?? e)); } };
      let crashed = false;
      try { await play(s, phase); } catch (e) { crashed = true; throw e; } finally {
        if (!crashed && !s.crashed) await probe.sample('end').catch((e) => probe.failed(e));
        await probe.stop();
        await s.step('Memory over the session', async () => {
          const summary = memorySummary(probe.samples);
          const result = { summary, samples: probe.samples, sites: probe.sites, probeFailures: probe.failures, probeError: probe.lastError };
          const why = memoryVerdict(summary, { crashed: s.crashed, played: s.last?.t ?? 0, failures: probe.failures, error: probe.lastError });
          if (why) throw new StepFailed(why, result);
          return result;
        });
      }
    },
  };
}

export const scenarios = [
  longScenario({
    id: 'long-mix', title: 'An hour in one page: opening race, fares, Race Dax, Ride along, on foot, the menu, more fares', minutes: 130, query: { opening: '1' },
    async play(s, phase) {
      const END = 3600 * SCALE;
      await phase('opening race', async () => {
        await s.step('Press "Start race"', async () => {
          await s.click(START_RACE);
          await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
          await s.goal({ kind: 'race', launch: true });
          await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
        });
        await s.step('Race to Marina Boulevard', async () => {
          await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase), { sim: 900, progress: (v) => v.race.s, stall: 75 });
          const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
          return { place: end.race.result.position };
        });
      });
      await phase('fares 1', async () => { const r = await fares(s, s.last.t + 600 * SCALE, 'A'); s.log('fares 1', JSON.stringify(r)); });
      await phase('race dax', async () => { if (s.last.sticky?.card) await shiftCard(s, 'Shift'); await raceDax(s, 'Race 2'); });
      await phase('ride along 1', () => rideAlong(s, 720 * SCALE, 'Ride 1'));
      await phase('on foot', () => onFoot(s, 240 * SCALE, 'Walk'));
      await phase('menu', () => menuPause(s, Math.max(5, 30 * SCALE), 'Menu'));
      await phase('fares 2', async () => { const r = await fares(s, Math.min(END - 600, s.last.t + 900 * SCALE), 'B'); s.log('fares 2', JSON.stringify(r)); });
      await phase('race dax 2', async () => { if (s.last.sticky?.card) await shiftCard(s, 'Shift B'); await raceDax(s, 'Race 3'); });
      await phase('ride along 2', () => rideAlong(s, Math.max(300 * SCALE, END - s.last.t), 'Ride 2'));
    },
  }),
  longScenario({
    id: 'long-ride', title: 'An hour of Ride along in one page (the game drives: many streets, many fares)', minutes: 110, query: { view: 'marina' },
    async play(s, phase) {
      await phase('ride along', () => rideAlong(s, 3600 * SCALE, 'Ride'));
    },
  }),
];
