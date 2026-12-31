// One player: a browser on the game with the bot in it (page.js), and what a scenario does with it:
// start the game, set the bot a goal, wait for something in game time, and write down what went wrong.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { taskLine } from './tasks.mjs';
import * as TUNE from '../../../../waterfront/race/tune.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const HZ = 60;

/** The script put in every page: bot-core.mjs (its exports taken off), screen.page.js and page.js, in one closure. */
export function pageScript(options = {}) {
  const core = readFileSync(path.join(here, 'bot-core.mjs'), 'utf8').replace(/^export /gm, '');
  const screen = readFileSync(path.join(here, 'screen.page.js'), 'utf8'), page = readFileSync(path.join(here, 'page.js'), 'utf8');
  return `(() => {\nif (window.__pt) return;\nconst PT_OPTIONS = ${JSON.stringify(options)};\n${core}\n${screen}\n${page}\n})();`;
}

/** A scenario's own page file as a script for the page: runs once, after the bot, with `pt` (window.__pt) in reach. */
export function addonScript(file) {
  const where = file instanceof URL ? fileURLToPath(file) : String(file), name = path.basename(where);
  return `(() => {\nconst pt = window.__pt;\nif (!pt || (pt.addons ??= new Set()).has(${JSON.stringify(name)})) return;\npt.addons.add(${JSON.stringify(name)});\n${readFileSync(where, 'utf8')}\n})();`;
}

/**
 * The browser file or channel of a run: PLAYTHROUGH_CHROMIUM names a file, PLAYTHROUGH_CHANNEL=chrome asks for the machine's own
 * Google Chrome (as the nightly run does), else the one the cloud containers keep in /opt/pw-browsers, else Playwright's own.
 */
export function whichBrowser(env = process.env, exists = existsSync) {
  const cloud = '/opt/pw-browsers/chromium';
  if (env.PLAYTHROUGH_CHROMIUM) return { executablePath: env.PLAYTHROUGH_CHROMIUM };
  if (env.PLAYTHROUGH_CHANNEL) return { channel: env.PLAYTHROUGH_CHANNEL };
  return exists(cloud) ? { executablePath: cloud } : {};
}
/** Its name for the report: 'Google Chrome 158.0.8127.88', the Chromium of the tests with its version, or what webdriver.mjs calls its own ('Safari 26.2'). */
export const browserName = (version, env = process.env) => (env.PLAYTHROUGH_BROWSER ? '' : env.PLAYTHROUGH_CHANNEL === 'chrome' && !env.PLAYTHROUGH_CHROMIUM ? 'Google Chrome ' : 'Chromium for tests ') + version;
/**
 * The browser for a run. `url`: the game's address. A bot never writes to a hosted service (the leaderboard,
 * the multiplayer rooms, analytics): the browser reaches no host but the game's own and this machine, whatever
 * page it plays (hostGuard).
 */
export async function launchBrowser({ gpu = false, headless = true, url = null } = {}) {
  // (PLAYTHROUGH_BROWSER=safari or webkitgtk: Safari and its engine, with a guard of their own. See webdriver.mjs)
  if (process.env.PLAYTHROUGH_BROWSER) return (await import('./webdriver.mjs')).launchWebDriver(process.env.PLAYTHROUGH_BROWSER);
  const { chromium } = await import('@playwright/test');
  return chromium.launch({
    headless,
    ...whichBrowser(),
    args: ['--mute-audio', '--no-sandbox', ...hostGuard(url), ...(gpu ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])],
  });
}
/**
 * Chromium's flags that keep the browser on the game's own host and this machine. Every other address goes
 * to a proxy that does not exist (this machine's port 9, where nothing listens), so the request fails at
 * once; and no other host name is found. Two rules, because a machine that sends its traffic through a proxy
 * of its own never looks a name up.
 */
export function hostGuard(url) {
  const hosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  try { if (url) hosts.add(new URL(url).hostname); } catch { /* no address: this machine only */ }
  return [
    '--proxy-server=http://127.0.0.1:9',
    '--proxy-bypass-list=' + [...hosts].join(';'),
    '--host-resolver-rules=' + ['MAP * ~NOTFOUND', ...[...hosts].map((h) => 'EXCLUDE ' + h)].join(', '),
  ];
}

/** The findings a picture is taken of when they happen. */
const PICTURED = new Set(['softlock', 'reset-pressed', 'not-a-number', 'race-behind-photo', 'fare-ended-unpaid', 'fare-paid-nothing', 'card-over-fare', 'in-the-air', 'rolled', 'water', 'long-wait', 'traffic-jam']);

/** "Start race" on the start menu: the button that stands there from the page's first moment (menu-starts/early-race.mjs), or where there is none the menu's own one behind it. */
export const START_RACE = '#early-race, #sticky-intro-race';

export class StepFailed extends Error {
  constructor(message, detail = {}) { super(message); this.name = 'StepFailed'; this.detail = detail; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The window of a run whose scenario names none: 480 by 300 pixels, smaller than any player's, to save memory.
 * PT_WINDOW=1280x720 in the environment gives those runs a player's window. The look for covered words needs one.
 */
export function playWindow(env = process.env) {
  const asked = /^([1-9]\d{2,3})x([1-9]\d{2,3})$/.exec(env.PT_WINDOW ?? '');
  if (env.PT_WINDOW && !asked) throw new Error(`PT_WINDOW is a width and a height in pixels, as 1280x720, not "${env.PT_WINDOW}"`);
  return asked ? { width: Number(asked[1]), height: Number(asked[2]) } : { width: 480, height: 300 };
}

export class Session {
  /**
   * options: { url (the game's address), out (a directory for this run's files), name, seed, skill ('novice' |
   * 'average' | 'expert'), slice (game seconds a drawn frame, .1), draw (draw every frame: slow), gpu, viewport, pictureWait (ms, 30,000), log }
   */
  constructor(browser, options) {
    this.browser = browser;
    this.o = { slice: .1, maxSpeed: 4, draw: false, skill: 'average', seed: 1, viewport: playWindow(), findingPictures: 6, coveredPictures: 4, pictureWait: 30_000, log: () => {}, ...options };
    this.steps = [];
    this.findings = [];
    this.trace = [];
    this.covered = new Map(); // (words that another panel lay on, for each pair of panels: coveredWords)
    this.errors = [];
    this.pictures = [];
    this.started = Date.now();
    this.memory = [];
    this.blocked = new Set(); // (other hosts the game asked for: the browser's guard finds none of them)
    this.memoryAt = 0;
    this.crashed = false;
    this.findingShots = this.coveredShots = 0;
    this.last = null;
    this.stopped = null; // (why the page was given up: every later call fails at once with it)
    this.closing = false;
    // (the game time of the whole run: a reload or a new page starts the game's own clock at 0 again)
    this.simBefore = 0;
    this.docT = 0;
  }

  /** Game seconds of the whole run so far, over every page load (scenario waits keep the page's own clock, view.t). */
  simNow() { return this.simBefore + this.docT; }

  log(...words) { this.o.log(`[${this.o.name}]`, ...words); }

  /** Open the game (a first visit: an empty profile) and wait for its start menu. `query`: the address's parameters. */
  async boot(query = {}, { storage = null, timeout = 420000, clockAt = null } = {}) {
    const page = await this.newVisit();
    this.clockAt = clockAt;
    await page.addInitScript(pageScript({ noDraw: !this.o.draw, slice: this.o.slice, maxSpeed: this.o.maxSpeed, turn: TUNE.PLAYER_DRIVE?.turn, clockAt: Number.isFinite(clockAt) ? clockAt : undefined }));
    // (a scenario's own page files, after the bot: each is one closure with `pt` in it)
    for (const file of [this.o.pageFiles ?? []].flat()) await page.addInitScript(addonScript(file));
    // (once: a reload() keeps what the game stored since)
    if (storage) await page.addInitScript((items) => { try { if (sessionStorage.getItem('pt-seeded')) return; sessionStorage.setItem('pt-seeded', '1'); for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v); } catch { /* no storage */ } }, storage);
    return this.open(query, timeout);
  }

  /**
   * The plain address, as a player opens it: without the robot in the page and without ?perf=1, which skips the first page with its
   * start menu that stands while the city loads (scenarios/first-visit.mjs). Nothing is waited for here, and view(), until() and drive()
   * need boot(): the scenario looks at the page itself, with call(). `scripts`: [[function, its argument], ...], run in the page before its own.
   */
  async visit(query = {}, { scripts = [] } = {}) {
    const page = await this.newVisit(), url = new URL(this.o.url);
    for (const [fn, arg] of scripts) await page.addInitScript(fn, arg);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    this.address = url.href;
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 120000 });
    this.plain = true; // (no robot in this page: nothing of it is held for a picture)
    return page;
  }

  /** A page in a new browser profile, whose faults go into this run's record. */
  async newVisit() {
    // (a second boot in one run: the profile before it closes first. Its page would play on beside the new one, with
    // its handlers still writing this run's errors, and close() closes only the last profile. CodeRabbit on PR 249)
    await this.context?.close().catch(() => {});
    this.plain = false;
    this.context = await this.browser.newContext({ viewport: this.o.viewport, deviceScaleFactor: 1, ...(this.o.context ?? {}) });
    this.page = await this.context.newPage();
    const page = this.page, origin = new URL(this.o.url).origin, host = new URL(this.o.url).hostname;
    // (the hosts the game asked for that are not its own: launchBrowser's guard lets none of them be found)
    const other = (address) => { try { const u = new URL(address); if (u.hostname && u.hostname !== host && !/^(data|blob|about):$/.test(u.protocol)) this.blocked.add(u.host); } catch { /* not an address */ } };
    page.on('request', (r) => other(r.url()));
    page.on('websocket', (ws) => other(ws.url()));
    // (a page that died, most often for lack of memory: every wait ends at once with that reason)
    this.gone = new Promise((_, no) => {
      page.on('crash', () => { this.crashed = true; no(new StepFailed('The browser tab crashed (out of memory is the usual cause)', { crash: true, memory: this.memory.at(-1) ?? null })); });
      page.on('close', () => no(new StepFailed('The browser tab closed', { crash: true })));
    });
    this.gone.catch(() => {});
    page.on('pageerror', (e) => this.errors.push({ kind: 'page-error', text: String(e.message).slice(0, 600), at: this.last?.t ?? null }));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = m.text();
      if (/GL Driver Message|KHR_parallel_shader_compile|Failed to load resource: net::ERR_(ABORTED|FAILED)/.test(text)) return;
      this.errors.push({ kind: 'console-error', text: text.slice(0, 600), at: this.last?.t ?? null });
    });
    page.on('requestfailed', (r) => {
      const why = r.failure()?.errorText ?? 'failed';
      if (new URL(r.url()).origin === origin && !/ERR_ABORTED|cancelled/i.test(why)) this.errors.push({ kind: 'request-failed', text: why + ' ' + r.url().slice(0, 300), at: this.last?.t ?? null });
    });
    page.on('response', (r) => {
      const a = new URL(r.url());
      if (a.origin === origin && r.status() >= 400) this.errors.push({ kind: 'http-' + r.status(), text: a.pathname.slice(0, 300), at: this.last?.t ?? null });
    });
    return page;
  }

  /**
   * Load the game again in the same browser profile, as a player who reloads the page: localStorage and
   * IndexedDB are kept. The page's calendar goes on from where it was (the clock of a reload does not go back).
   */
  async reload(query = {}, { timeout = 420000 } = {}) {
    if (!this.page) throw new StepFailed('reload() before boot()');
    const at = await this.call(() => Date.now()).catch(() => null);
    // (the next page's calendar starts where this one is: Playwright gives an init script its argument)
    if (Number.isFinite(at)) await this.page.addInitScript((ms) => { window.__pt?.setDate(ms); }, at);
    return this.open(query, timeout);
  }

  /** Go to the game with these parameters and wait for its start menu. */
  async open(query, timeout) {
    if (this.stopped) throw new StepFailed(this.stopped, { hang: true, stopped: true });
    const page = this.page;
    const url = new URL(this.o.url);
    // (?perf gives the test hooks; ?readyHold=1 keeps the wait for the city that players have, which ?perf turns off.
    // ?raceCars=8: a race of eight cars, as the bots' place and prize checks were first made. Without it the game sizes
    // the field by its frames (race/index.js fieldSizeFor, PR 334: 24 cars, 20 on a phone, 10 on a slow machine), and
    // the bot's sliced clock reads as a slow machine. A scenario can ask for a field, raceCars: '24', or for the
    // game's own choice, raceCars: null; PT_RACE_CARS=24 gives every scenario that field)
    const raceCars = process.env.PT_RACE_CARS || '8';
    // ?loopFare=1: a rider to Fort Point follows the opening race. The game does so by itself until its second game is the
    // getaway mission; the plays of the first visit go on with the rider either way.
    const loopFare = query.opening === '1' ? '1' : null;
    for (const [k, v] of Object.entries({ perf: '1', mute: '1', quality: 'low', analytics: 'off', mp: '0', readyHold: '1', raceCars, loopFare, ...query, ...(process.env.PT_RACE_CARS ? { raceCars } : {}) })) if (v !== null && v !== undefined) url.searchParams.set(k, String(v));
    this.address = url.href;
    const t0 = Date.now();
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 120000 });
    const deadline = Date.now() + timeout;
    for (;;) {
      const v = await this.view();
      if (v.dialog || v.failure) throw new StepFailed('The game showed its failure dialog while starting: ' + (v.dialog ?? v.failure?.message), { failure: v.failure });
      // (v.shown: the loading photo is gone. It hides the menu until the city behind it is complete, seconds after the first frame)
      if (v.ready && v.shown !== false && v.mode === 'intro' && await this.call(() => { const b = document.getElementById('drive'), r = document.getElementById('sticky-intro-race'); return Boolean(b && !b.disabled && (!r || !r.disabled)); })) break;
      if (v.ready && v.mode !== 'intro') break; // (a start that walks straight in: the Sutro Baths)
      if (Date.now() > deadline) throw new StepFailed(`The start menu did not come within ${Math.round(timeout / 1000)} s`, { view: v });
      await sleep(500);
    }
    this.bootSeconds = +((Date.now() - t0) / 1000).toFixed(1);
    // (through call(): a page that stops answering here fails in a minute, not at the end of the scenario's budget)
    this.revision = await this.call(() => document.querySelector('meta[name="fogcity-revision"]')?.content ?? null);
    await this.call(([skill, seed, step]) => { window.__pt.setSkill(skill, seed); window.__pt.padOn(true); window.__pt.stepName = step; }, [this.o.skill, this.o.seed, this.stepName ?? null]);
    await this.warp(true);
    return this.view();
  }

  /** Set the page's calendar (Date) to `ms`, epoch ms: a device clock that is changed while the game runs. */
  async setDate(ms) { return this.call((t) => window.__pt.setDate(t), ms); }

  /** The warp: each drawn frame is `slice` seconds of game time. Off: the real clock. */
  async warp(on) { return this.call(([on, slice]) => window.__pt.setWarp(on, slice), [on, this.o.slice]); }

  /** The game now (page.js pt.view), with the bot's new findings, trace and covered words taken into this session. */
  async view() {
    const got = await this.call(() => {
      const pt = window.__pt;
      return { view: pt.view(), findings: pt.takeFindings(), trace: pt.takeTrace(), covered: pt.takeCovered() };
    });
    this.trace.push(...got.trace);
    for (const c of got.covered) {
      const key = c.what + '|' + c.by, had = this.covered.get(key) ?? { what: c.what, by: c.by, seconds: 0, most: 0, text: '', byText: '', steps: [] };
      had.seconds++;
      if (c.share > had.most) Object.assign(had, { most: c.share, text: c.text, byText: c.byText });
      if (c.step && !had.steps.includes(c.step)) had.steps.push(c.step);
      this.covered.set(key, had);
      // A picture of each pair that stays for 3 s, while the panel still lies there (a few a run).
      if (had.seconds >= 3 && had.most >= .4 && had.picture === undefined && !this.closing && this.coveredShots < this.o.coveredPictures) {
        had.picture = null; // (asked for once, also when it fails)
        had.picture = await this.picture(`covered-${++this.coveredShots}-${c.what.replace(/[^\w-]+/g, '-')}`).catch(() => null);
      }
    }
    this.last = got.view;
    if (got.view.ready && Number.isFinite(got.view.t)) {
      if (got.view.t < this.docT - 1) this.simBefore += this.docT; // (a new page: its clock began at 0)
      this.docT = got.view.t;
    }
    // (memory, twice a minute: a game that grows without end is a finding of its own)
    if (got.view.ready && got.view.memory && Date.now() - this.memoryAt > 30000) {
      this.memoryAt = Date.now();
      this.memory.push({ t: got.view.t, ...got.view.memory });
    }
    for (const f of got.findings) {
      this.findings.push(f);
      this.log('finding', f.type, `at ${f.x}, ${f.z}`, f.street ?? '', f.step ? `(${f.step})` : '', findingNote(f));
      // A picture of the worst ones (a few a run: a picture takes seconds on the software renderer). None in the
      // last look at close: the report is written after it, and a slow page would hold it for minutes.
      if (PICTURED.has(f.type) && !this.closing && this.findingShots < this.o.findingPictures) {
        this.findingShots++;
        f.picture = await this.picture(`finding-${this.findings.length}-${f.type}`).catch(() => null);
      }
    }
    return got.view;
  }

  /** Run `fn(arg)` in the page. Ends with the reason when the tab has crashed, and after a minute without an answer. */
  async call(fn, arg) {
    if (this.stopped) throw new StepFailed(this.stopped, { hang: true, stopped: true });
    let timer = null;
    const slow = new Promise((_, no) => { timer = setTimeout(() => no(new StepFailed('The page did not answer for 60 s (it hangs, or it is out of memory)', { hang: true })), 60000); });
    try { return await Promise.race([this.page.evaluate(fn, arg), this.gone, slow]); }
    finally { clearTimeout(timer); }
  }

  /** What the bot does now: { kind: 'idle' | 'brake' | 'race' | 'route' | 'points' | 'walk', ... } (page.js). */
  async goal(goal) { return this.call((g) => window.__pt.setGoal(g), goal); }

  /** A click on a control, made in the page (a pointer click can wait many seconds on a software-drawn frame). Of several it takes the first that shows. */
  async click(selector, { must = true } = {}) {
    const done = await this.call((sel) => {
      const shows = (e) => { const b = e.getBoundingClientRect(); return b.width && b.height && getComputedStyle(e).visibility !== 'hidden'; };
      const all = [...document.querySelectorAll(sel)], el = all.find(shows) ?? all[0];
      if (!el) return 'missing';
      if (el.disabled) return 'disabled';
      // (a part of the pause menu that is in another tab of it, waterfront/menu-layers: a player presses that tab first)
      const off = el.closest('.ml-off[data-ml-tab]');
      if (off) document.querySelector(`.ml-tabs button[data-tab="${off.dataset.mlTab}"]`)?.click();
      if (!shows(el)) return 'hidden';
      el.click();
      return 'ok';
    }, selector);
    if (done !== 'ok' && must) throw new StepFailed(`Could not press ${selector}: it is ${done}`);
    return done === 'ok';
  }

  /** The pause menu's tab that holds a control (waterfront/menu-layers), opened when another one is up. Returns the tab's name, or null when the control shows already. */
  async showTab(selector) {
    return this.call((sel) => {
      const off = document.querySelector(sel)?.closest('.ml-off[data-ml-tab]');
      if (!off) return null;
      document.querySelector(`.ml-tabs button[data-tab="${off.dataset.mlTab}"]`)?.click();
      return off.dataset.mlTab;
    }, selector);
  }

  /** A key that acts once (f, e, r, t, l, Escape), pressed as a player presses it. */
  async key(key) { return this.call((k) => window.__pt.key(k), key); }
  async tap(button, polls = 8) { return this.call(([b, n]) => window.__pt.tap(b, n), [button, polls]); }
  /**
   * The same press, until the button is up again. (`tap` comes back at once: on a slow machine three taps in a row, the menu, its B and the D-pad, were down
   * together, none did its part, and the gun stayed out for the rest of the play. Seen on GitHub's machines, 2026-12-30.)
   */
  async press(button, polls = 8) {
    await this.tap(button, polls);
    for (let n = 0; n < 200 && await this.call(() => window.__pt.bot.taps.size > 0); n++) await new Promise((done) => setTimeout(done, 50));
  }
  async quiet(type, seconds = 3) { return this.call(([t, s]) => window.__pt.quiet(t, s), [type, seconds]); }
  async eval(fn, arg) { return this.call(fn, arg); }

  /**
   * Wait for `done(view)` to be true. `sim`: the game seconds it may take (counted on the simulation's own
   * clock); `wall`: the real seconds (for a wait where the simulation does not run: the menu, a load).
   * Fails at once on the game's failure dialog or a `fail(view)` that returns a reason.
   */
  async until(what, done, { sim = 60, wall = null, fail = null, every = 400 } = {}) {
    const v0 = await this.view();
    const simEnd = v0.ready ? v0.t + sim : null, wallEnd = Date.now() + (wall ?? Math.max(120, sim * 4)) * 1000;
    let told = Date.now();
    for (;;) {
      const v = await this.view();
      await this.filmed(v);
      if (Date.now() - told > 30000 && v.ready) {
        told = Date.now();
        this.log(`... ${what}: game ${v.t.toFixed(0)} s, at ${v.car.x.toFixed(0)}, ${v.car.z.toFixed(0)}, ${(v.car.speed * 2.237).toFixed(0)} mph, race ${v.race.phase} ${Math.round(v.race.s)} m, fare ${v.fare.phase ?? 'none'} ${Math.round(v.route.s)} of ${Math.round(v.route.length)} m${v.bot.plan?.why ? ', ' + v.bot.plan.why : ''}${v.memory?.heapMB ? `, heap ${v.memory.heapMB} MB` : ''}`);
      }
      if (v.dialog || v.failure) throw new StepFailed(`The game showed its failure dialog while waiting for: ${what}`, { dialog: v.dialog, failure: v.failure });
      if (v.bot?.error) throw new StepFailed(`The bot stopped (${v.bot.error.split('\n')[0]}) while waiting for: ${what}`, { bot: v.bot });
      if (done(v)) return v;
      const why = fail?.(v);
      if (why) throw new StepFailed(`${what}: ${why}`, { view: brief(v) });
      if (simEnd !== null && v.ready && v.t > simEnd) throw new StepFailed(`${what}: not within ${sim} s of game time`, { view: brief(v), timeout: 'sim' });
      if (Date.now() > wallEnd) throw new StepFailed(`${what}: not within ${Math.round((wall ?? Math.max(120, sim * 4)))} s of real time (game time ${v.ready ? (v.t - (v0.t ?? 0)).toFixed(0) : '?'} s)`, { view: brief(v), timeout: 'wall' });
      await sleep(every);
    }
  }

  /**
   * Drive: set the bot `goal` and wait for `done(view)`. `progress(view)` is a number that must keep growing
   * (metres along the route or the course); when it has not grown by 15 in `stall` game seconds that the car
   * was free to move in (not held at a signal, not boarding), the drive fails. The bot is left on its goal.
   */
  async drive(what, goal, done, { sim = 600, progress = null, stall = 90, fail = null } = {}) {
    await this.goal(goal);
    let best = -Infinity, since = null;
    return this.until(what, done, { sim, fail: (v) => {
      const why = fail?.(v);
      if (why) return why;
      if (!progress) return null;
      const p = progress(v);
      if (since === null || p > best + 15 || p < best - 200 || v.waitingFor || v.race.brakesHeld) { best = p; since = v.t; return null; }
      return v.t - since > stall ? `the car made no progress for ${stall} s of game time (it is ${Math.round(p)} m along)` : null;
    } });
  }

  /** Let `seconds` of game time pass. */
  async pass(seconds) { const v0 = await this.view(); return this.until(`${seconds} s to pass`, (v) => v.t >= v0.t + seconds, { sim: seconds + 30 }); }

  /** One named step of a scenario. A step that throws is a failed step with a picture; the scenario decides whether to go on. */
  async step(name, fn, { task = this.o.task ?? null } = {}) {
    // (simStart: the page's own clock, which scenarios compare with view.t; the step's length is run time)
    const entry = { name, ok: false, simStart: this.last?.t ?? 0, wallStart: Date.now() }, runStart = this.simNow();
    // (the task of the board that this step tests: tasks.mjs)
    if (task) entry.task = taskLine(task);
    this.steps.push(entry);
    this.stepName = name;
    if (this.page) await this.call((n) => { window.__pt.stepName = n; }, name).catch(() => {});
    this.log('step', name);
    const stoppedBefore = this.stopped;
    try {
      const result = await fn();
      // (the session stopped in this step, in a call whose answer the step did not need: a wait whose last look
      // was enough. The step fails with the reason; the page is gone, so no picture)
      if (this.stopped && !stoppedBefore) throw new StepFailed(this.stopped, { hang: true, stopped: true });
      entry.ok = true;
      if (result !== undefined) entry.result = result;
    } catch (error) {
      entry.error = String(error.message ?? error).split('\n')[0];
      if (error instanceof StepFailed) entry.detail = error.detail;
      else entry.stack = String(error.stack ?? '').split('\n').slice(0, 4).join(' | ');
      entry.picture = await this.picture(`${this.steps.length}-${slug(name)}`).catch(() => null);
      this.log('FAILED', name, '·', entry.error);
      if (entry.task) this.log('  task', entry.task);
      // (the job log is all that a cloud session can read of a CI run: it cannot download the run's pictures and
      // records. So the failed step's last look, and what the step before it ended with, go into the log too)
      if (entry.detail && Object.keys(entry.detail).length) this.log('  detail', clip(entry.detail));
      else if (entry.stack) this.log('  stack', entry.stack);
      const before = this.steps.at(-2);
      if (before?.result !== undefined) this.log('  after', before.name, '·', clip(before.result));
    }
    entry.simSeconds = +(this.simNow() - runStart).toFixed(1);
    entry.wallSeconds = +((Date.now() - entry.wallStart) / 1000).toFixed(1);
    delete entry.wallStart;
    return entry;
  }

  /** With `--film N`: a picture every N seconds of the page's game time, to look at a run by eye. */
  async filmed(v) {
    if (!this.o.film || !v.ready || this.closing || v.t < (this.nextFilm ?? 0)) return;
    this.nextFilm = v.t + this.o.film;
    this.films = (this.films ?? 0) + 1;
    await this.picture(`film-${String(this.films).padStart(3, '0')}-${Math.round(v.t)}s`);
  }

  /** A picture of the game now, or null when the machine is too slow for one. One at a time: the thumbs of a touch player look at the page
   *  beside the step, and the second of two pictures at once took the first one's drawing for the page's own and left it on. */
  picture(name) {
    const mine = (this.taking ?? Promise.resolve()).then(() => this.take(name));
    this.taking = mine.catch(() => {});
    return mine;
  }

  /** Drawing on for three frames (the game stands still meanwhile), then off again. */
  async take(name) {
    if (!this.o.out || !this.page || this.crashed || this.stopped) return null;
    mkdirSync(this.o.out, { recursive: true });
    const type = this.page.pictureType ?? 'jpeg'; // (Safari gives a PNG and nothing else)
    const file = path.join(this.o.out, `${this.o.name}-${name}.${type === 'png' ? 'png' : 'jpg'}`);
    // (through call(): a tab that hangs or crashes ends the picture with that reason, and the run records it. The
    // game is let go in `finally` also when the hold itself timed out. When the page does not answer that either,
    // the game may still be held: the session stops, so the rest of the run fails at once and not at each wait)
    try {
      // (a page without the robot in it, visit(), draws by itself, and a long piece of work in it is no reason to end the run)
      if (!this.plain) await this.call(async () => { const pt = window.__pt; if (!pt) return; pt.wasDrawing = pt.drawing(); pt.hold(true); pt.draw(true); await pt.frames(3); });
      // (a machine that still loads the city may need more than 30 s for one: the run notes it in `errors` and plays on
      // without this picture. On 2026-12-24 one such picture failed the wait for green, and with it the whole loop)
      const late = await this.page.screenshot({ path: file, type, ...(type === 'jpeg' ? { quality: 70 } : {}), timeout: this.o.pictureWait }).then(() => null, (e) => e);
      if (late && !/Timeout \d+ms/.test(late.message)) throw late;
      if (late) { this.errors.push({ kind: 'picture', text: `No picture "${name}": ${late.message.split('\n')[0]}`, at: this.last?.t ?? null }); return null; }
    } finally {
      const freed = this.plain || await this.call(() => { const pt = window.__pt; if (!pt) return; if (pt.wasDrawing !== undefined) pt.draw(pt.wasDrawing); delete pt.wasDrawing; pt.hold(false); }).then(() => true, () => false);
      if (!freed && !this.crashed) await this.stop('The game is still held after a picture: the page did not answer when the runner let it go (it hangs, or it is out of memory)');
    }
    this.pictures.push(path.basename(file));
    return path.basename(file);
  }

  /** The words that another panel lay on, so that a player could not read them: [{ what, by, seconds, most (the largest share), text, byText, steps }], the worst first. */
  coveredWords() { return [...this.covered.values()].sort((a, b) => b.seconds * b.most - a.seconds * a.most); }

  /** The run's record. */
  report(extra = {}) {
    // (a stopped session is a failed run even when no step failed: a stop between steps is a failed entry of its own)
    const steps = this.stopped && !this.steps.some((s) => !s.ok && s.detail?.stopped)
      ? [...this.steps, { name: 'The session stopped', ok: false, error: this.stopped, detail: { stopped: true } }] : [...this.steps];
    // (the game goes on when the car loses a number, main.js wholeCar: that is a fault of the game all the same)
    const lost = this.findings.find((f) => f.type === 'not-a-number');
    if (lost && steps.every((s) => s.ok)) steps.push({ name: 'The car keeps its numbers', ok: false, error: `A number of the car got lost at ${lost.t} s (${lost.step ?? 'between two steps'})`, detail: lost });
    // (a race that counts while the loading photo still stands takes its start away from the player: main.js gameSeen)
    const unseen = this.findings.find((f) => f.type === 'race-behind-photo');
    if (unseen) steps.push({ name: 'A race counts when the player sees the game', ok: false, error: `The race was at "${unseen.racePhase}" behind the loading photo at ${unseen.t} s (${unseen.step ?? 'between two steps'})`, detail: unseen });
    const failed = steps.filter((s) => !s.ok);
    return {
      name: this.o.name, scenario: this.o.scenario ?? null, seed: this.o.seed, skill: this.o.skill, slice: this.o.slice, draw: Boolean(this.o.draw), address: this.address ?? null, revision: this.revision ?? null, browser: this.o.browserName ?? null,
      result: failed.length ? 'fail' : 'pass', failedSteps: failed.map((s) => s.name), stopped: this.stopped,
      bootSeconds: this.bootSeconds ?? null, simSeconds: +this.simNow().toFixed(1), wallSeconds: +((Date.now() - this.started) / 1000).toFixed(1),
      steps, findings: this.findings, covered: this.coveredWords(), errors: dedupe(this.errors), pictures: this.pictures,
      earnings: this.last?.earnings ?? null, memory: this.memory, crashed: this.crashed, blockedHosts: [...this.blocked].sort(), trace: this.trace, ...extra,
    };
  }

  /**
   * Give the page up: every later call fails at once with `reason`, and the browser context is closed (a page
   * that hangs answers nothing; what the run has found so far is kept, and its report is still written).
   */
  async stop(reason) {
    if (this.stopped) return;
    this.stopped = reason;
    this.log('STOPPED', '·', reason);
    let timer = null;
    await Promise.race([this.context?.close().catch(() => {}), new Promise((r) => { timer = setTimeout(r, 30000); })]);
    clearTimeout(timer);
  }

  async close() {
    // (the last look takes the findings since the one before, without pictures: see view())
    this.closing = true;
    try { if (this.page && !this.stopped) await this.view(); } catch { /* the page is gone */ }
    await this.context?.close().catch(() => {});
  }
}

function dedupe(errors) {
  const seen = new Map();
  for (const e of errors) { const k = e.kind + ' ' + e.text; if (seen.has(k)) seen.get(k).count++; else seen.set(k, { ...e, count: 1 }); }
  return [...seen.values()];
}
const slug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
/** The part of a view worth keeping in a failed step. */
export function brief(v) {
  if (!v?.ready) return v;
  return { t: v.t, mode: v.mode, car: { x: +v.car.x.toFixed(1), z: +v.car.z.toFixed(1), speed: +v.car.speed.toFixed(1), heading: +(v.car.heading ?? 0).toFixed(2) }, onFoot: v.onFoot && { x: +v.onFoot.x.toFixed(1), z: +v.onFoot.z.toFixed(1) },
    route: v.route && { s: Math.round(v.route.s), length: Math.round(v.route.length), cross: +(v.route.cross ?? 0).toFixed(1) }, waitingFor: v.waitingFor,
    fare: { phase: v.fare.phase, left: v.fare.left, passenger: v.fare.passenger, target: v.fare.target && { x: +v.fare.target.x.toFixed(1), z: +v.fare.target.z.toFixed(1), s: Math.round(v.fare.target.s ?? 0) } },
    race: { phase: v.race.phase, course: v.race.course, s: Math.round(v.race.s), finish: Math.round(v.race.finish), seconds: +v.race.seconds.toFixed(1), notice: v.race.notice },
    cents: v.earnings?.cents, bot: v.bot?.input && { throttle: +(v.bot.input.throttle ?? 0).toFixed(2), brake: +(v.bot.input.brake ?? 0).toFixed(2), steer: +(v.bot.input.steer ?? 0).toFixed(2), reverse: v.bot.input.reverse || undefined, limit: v.bot.input.limit,
      // (what the bot holds back for: "no way round" and the thing in the way, its kind, id, metres ahead and to the side)
      why: v.bot.plan?.why ?? undefined, lead: v.bot.plan?.lead ?? undefined }, menuOpen: v.menuOpen,
    // (a touch run: where the thumbs hold the two sticks, -1 to 1, and what the game offers to tap)
    touch: v.extra?.touch && { steer: v.extra.touch.steer, drive: v.extra.touch.drive, interact: v.extra.touch.interact, hint: v.extra.touch.resetHint } };
}

/**
 * The end of a finding's log line: what the car last touched (a car, a streetcar, a person: the game names it)
 * and why the bot held back. Only the log line of a cloud run reaches a reader (its files do not), and a stuck
 * car that touched nothing stands at a building or a curb.
 */
export function findingNote(f) {
  const words = [];
  if (f?.contact?.key) words.push(`touched ${f.contact.key}`);
  if (f?.by) words.push(`by ${f.by}, from ${f.mph} mph` + (f.closing ? `, closing at ${f.closing} mph` : ''));
  if (f?.plan?.why) words.push(`bot: ${f.plan.why}`);
  if (f?.why) words.push(`why: ${f.why}`);
  return words.length ? '· ' + words.join(', ') : '';
}

/** One line of JSON for the log, cut at `n` characters. */
export function clip(o, n = 700) {
  let t;
  try { t = JSON.stringify(o) ?? String(o); } catch { t = String(o); }
  return t.length > n ? `${t.slice(0, n)}…` : t;
}
export { HZ, sleep, writeFileSync };
