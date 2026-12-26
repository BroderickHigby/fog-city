// The touch player's hands: real touch input from the DevTools protocol (Input.dispatchTouchEvent), which
// the game cannot tell from a finger (Chromium turns it into pointer events of type "touch", and a tap into
// a click). Two thumbs drive (the steering stick and the drive stick, touch-driving.mjs); a third finger
// taps buttons. The page side (touch.page.js) holds the virtual clock while new touches are on their way.
import { fingersFor, layoutProblems, DEVICES } from './touch-core.mjs';
import { StepFailed, sleep } from './session.mjs';

const IDS = { steer: 1, drive: 2, 'key:drift': 3, 'key:shift': 4, 'key:w': 5, 'key:s': 6, 'key:rocket': 7, tap: 9 };

export class TouchPlayer {
  constructor(s, device) {
    this.s = s;
    this.device = device;
    this.d = DEVICES[device];
    this.held = new Map(); // name -> { x, y }
    this.stopped = false;
    this.busy = 0;
    this.errors = [];
    this.taps = [];
    this.layout = []; // every layout look: { where, problems }
    this.resets = [];
  }

  /** After s.boot: the protocol session, the device's safe area, and the loop that sends the thumbs' touches. */
  async start() {
    this.cdp = await this.s.context.newCDPSession(this.s.page);
    // (the page pings when it holds the clock for new touches: the loop wakes at once)
    await this.s.page.exposeBinding('__ptTouchPing', () => { this.wake?.(); }).catch((error) => this.errors.push('binding: ' + error.message));
    await this.setSafeArea(this.d.safe);
    this.loop = this.run();
    return this;
  }
  async setSafeArea(safe) {
    try { await this.cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: safe }); this.safe = safe; }
    catch (error) { this.errors.push('safe area: ' + error.message); }
  }
  /** Turn the device (a new viewport and safe area), as a player turns the phone. */
  async rotate(device) {
    this.device = device;
    this.d = DEVICES[device];
    await this.lift();
    await this.s.page.setViewportSize(this.d.viewport);
    await this.setSafeArea(this.d.safe);
    await sleep(300);
  }
  async stop() {
    this.stopped = true;
    await this.loop?.catch(() => {});
    await this.lift().catch(() => {});
  }

  async run() {
    while (!this.stopped) {
      if (!this.busy) {
        try {
          this.pumping = true;
          const reset = await this.pump().finally(() => { this.pumping = false; });
          if (reset) await this.reset(reset);
          else await this.watchPrompt();
        }
        catch (error) {
          if (this.s.crashed || /closed|Target|crash/i.test(String(error.message))) return;
          this.errors.push(String(error.message).split('\n')[0]);
        }
      }
      await new Promise((done) => { const timer = setTimeout(done, 250); this.wake = () => { clearTimeout(timer); done(); }; });
      this.wake = null;
    }
  }
  async pump() {
    const tm = (this.timing ??= { pumps: 0, take: 0, place: 0, release: 0 });
    let t0 = Date.now();
    const got = await this.s.page.evaluate(() => window.__pt?.touchTake?.() ?? null);
    tm.take += Date.now() - t0;
    if (!got) return;
    if (got.pending) {
      const p = got.pending;
      tm.pumps++;
      t0 = Date.now();
      try { await this.place(fingersFor(p.want, got.rects, { speed: p.speed, race: p.race, tune: p.tune, starts: this.startsFor(got.starts) })); }
      finally { tm.place += Date.now() - t0; t0 = Date.now(); await this.s.page.evaluate((names) => window.__pt.touchRelease(names), [...this.held.keys()]); tm.release += Date.now() - t0; }
    } else if (got.held) await this.s.page.evaluate(() => window.__pt.touchRelease());
    return got.reset;
  }

  async send(type, points) {
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([name, p]) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, id: IDS[name] ?? 20, radiusX: 8, radiusY: 8, force: 1 })) });
  }
  /** The game's landing points of the stick fingers that are still down (a lifted finger lands anew). */
  startsFor(starts = {}) {
    const out = {};
    for (const name of ['steer', 'drive']) if (starts[name] && this.held.has(name)) out[name] = starts[name];
    return out;
  }
  /** Put the fingers where `target` says: lift the ones not in it, land the new ones, move the rest. */
  async place(target) {
    for (const [name, p] of [...this.held]) if (!target[name]) { await this.send('touchEnd', [[name, p]]); this.held.delete(name); }
    const fresh = Object.keys(target).filter((n) => !this.held.has(n));
    if (fresh.length) {
      // (a stick takes its zero where the thumb lands: land at the middle, then move)
      for (const name of fresh) {
        const land = target[name].land ?? target[name];
        this.held.set(name, { x: land.x, y: land.y });
        await this.send('touchStart', [...this.held]);
      }
    }
    let moved = false;
    for (const [name, p] of Object.entries(target)) {
      const h = this.held.get(name);
      if (Math.abs(h.x - p.x) > .05 || Math.abs(h.y - p.y) > .05) { this.held.set(name, { x: p.x, y: p.y }); moved = true; }
    }
    if (moved) {
      await this.send('touchMove', [...this.held]);
      // (Chromium hands a touch move to the page with its next frame; the page's quiet hold makes those frames
      // quick, so no flush is needed. PT_FLUSH=1: a second move a tenth of a pixel on, which flushes the first)
      if (process.env.PT_FLUSH === '1') await this.send('touchMove', [...this.held].map(([n, p]) => [n, { x: p.x + .1, y: p.y }]));
    }
    if (moved || fresh.length) await this.confirm(target);
  }
  /**
   * Wait until the game's sticks read what the fingers say (Chromium hands a touch move to the page with the
   * next frame, not at once). The clock stays held meanwhile, so the game never steps on an old stick.
   */
  async confirm(target) {
    const percent = (v) => (v === undefined ? null : Math.round(v * 100));
    const want = { steer: percent(target.steer?.value), drive: percent(target.drive?.value), up: percent(target.steer?.up) };
    const r = await this.s.page.evaluate((want) => window.__pt.touchWait(want, 1500), want);
    this.confirmMs = (this.confirmMs ?? 0) + r.ms;
    if (!r.ok && process.env.PT_DEBUG) console.log('unconfirmed', JSON.stringify(want), JSON.stringify(r));
    if (!r.ok) { this.unconfirmed = (this.unconfirmed ?? 0) + 1; if (this.unconfirmed <= 5) this.errors.push(`stick did not follow: want ${JSON.stringify(want)}, game reads ${JSON.stringify(r.got)}`); }
    return r.ok;
  }

  /** Lift every finger (before a tap, as a player takes a thumb off a stick to press a button). */
  async lift() {
    // (not in the middle of a placing: that one would wait for sticks whose fingers are gone)
    this.busy++;
    try {
      while (this.pumping) await sleep(5);
      const had = this.held.size;
      for (const [name, p] of [...this.held]) { await this.send('touchEnd', [[name, p]]); this.held.delete(name); }
      // (the page sends a new input only when it changes: with the thumbs off, the next look must place them again)
      if (had && !this.stopped) await this.s.eval(() => window.__pt.touchAgain()).catch(() => {});
    } finally { this.busy--; }
  }

  /**
   * A tap with one finger at the middle of the first visible element for `selector` (or `text` in it).
   * The thumbs come off the sticks first and go back on the bot's next look. Returns the look at the
   * control: { state: 'ok' | 'missing' | 'hidden' | 'disabled', covered, rect }. must: fail the step when it is not 'ok'.
   */
  async tap(selector, { text = null, must = true, hold = 60 } = {}) {
    this.busy++;
    try {
      while (this.pumping) await sleep(5);
      await this.lift();
      const measure = () => this.s.eval(([sel, text]) => {
        const all = [...document.querySelectorAll(sel)].filter((el) => !text || el.textContent.trim().toLowerCase().includes(text.toLowerCase()));
        const el = all.find((el) => el.getClientRects().length && !el.closest('[hidden]') && getComputedStyle(el).visibility !== 'hidden') ?? null;
        if (!el) return { state: all.length ? 'hidden' : 'missing' };
        el.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        const top = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
        const covered = top && (el === top || el.contains(top)) ? null : top ? (top.id ? '#' + top.id : top.tagName.toLowerCase() + (top.className && typeof top.className === 'string' ? '.' + top.className.split(' ')[0] : '')) : 'off the screen';
        return { state: el.disabled ? 'disabled' : 'ok', x, y, covered, rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } };
      }, [selector, text]);
      let look = await measure();
      // (a panel that opens on the next frame: a player looks again for a moment)
      for (let k = 0; k < 3 && (look.state === 'hidden' || look.state === 'disabled') && must; k++) { await sleep(350); look = await measure(); }
      // (a panel that slides in or scrolls: look again once it stands still)
      if (look.covered) { await sleep(350); look = { ...(await measure()), firstLook: look.covered }; }
      // (a control that still moves, as the start menu's More list slides in: the thumb waits until it stands, or
      // the tap lands on its neighbour; "Ride along" became "QA ride" so)
      for (let k = 0; k < 8 && look.state === 'ok'; k++) {
        await sleep(150);
        const again = await measure();
        const still = again.state === 'ok' && Math.abs(again.x - look.x) < 2 && Math.abs(again.y - look.y) < 2;
        look = { ...again, ...(look.firstLook ? { firstLook: look.firstLook } : {}) };
        if (still) break;
      }
      const entry = { selector, text, t: this.s.last?.t ?? null, ...look };
      this.taps.push(entry);
      if (look.state === 'ok' && look.covered === 'off the screen') look.state = 'off-screen'; // (a touch there is lost)
      if (look.state === 'ok') {
        // (the control can move between the look and the touch: then the tap's click lands beside it, and a player
        // taps again. The page notes where the click lands; a tap whose click reached the control, or whose touch did
        // when no click came, is done. Two taps more at most, each at the control's new place.)
        for (let again = 0; ; again++) {
          // (a second tap near the first within the double-tap time is a double tap to the browser, and its click is
          // lost: a player's next tap comes later. On iPad "‹ Back" and "Back to grid" sit at the same spot.)
          const last = this.lastTap, gap = last && Math.hypot(look.x - last.x, look.y - last.y) < 40 ? 450 - (Date.now() - last.at) : 0;
          if (gap > 0) await sleep(gap);
          const watching = await this.s.eval(([sel, text]) => window.__pt.tapWatch?.(sel, text) ?? false, [selector, text]).catch(() => false);
          await this.send('touchStart', [['tap', look]]);
          await sleep(hold);
          await this.send('touchEnd', [['tap', look]]);
          this.lastTap = { x: look.x, y: look.y, at: Date.now() };
          const landed = watching ? await this.s.eval(() => window.__pt.tapLanded(2000)).catch(() => null) : null;
          if (!landed) { await sleep(120); break; } // (the click comes after the tap gesture)
          if (landed.click ? landed.click.ok : landed.down?.ok) break;
          // (held: the click landed on another control, and the page held it back; touch.page.js tapWatch)
          const miss = { at: { x: Math.round(look.x), y: Math.round(look.y) }, landedOn: landed.click?.on ?? landed.down?.on ?? 'nothing', click: Boolean(landed.click), ...(landed.click?.held ? { held: true } : {}) };
          (entry.missed ??= []).push(miss);
          if (process.env.PT_DEBUG) console.log('tap missed', selector, text ?? '', JSON.stringify(miss));
          if (again >= 2) break;
          await sleep(450); // (a player sees the miss first, and a tap at once would be a double tap)
          const now = await measure();
          if (now.state !== 'ok' || now.covered) break;
          look = now;
          entry.retapAt = { x: Math.round(now.x), y: Math.round(now.y) };
        }
      }
      if (look.covered && look.state === 'ok') await this.s.eval(([sel, cover]) => window.__pt.finding('touch-covered', { control: sel, cover }), [selector + (text ? ` "${text}"` : ''), look.covered]);
      if (must && look.state !== 'ok') throw new StepFailed(`Could not tap ${selector}${text ? ` "${text}"` : ''}: it is ${look.state}`, { look });
      if (must && look.covered) throw new StepFailed(`The tap on ${selector}${text ? ` "${text}"` : ''} lands on ${look.covered}, which covers it`, { look });
      if (must && entry.missed?.length === 3) throw new StepFailed(`Three taps on ${selector}${text ? ` "${text}"` : ''} landed beside it (on ${entry.missed.map((m) => m.landedOn).join(', ')}): it moved under the thumb each time`, { look, missed: entry.missed });
      return look;
    } finally {
      await this.s.eval(() => window.__pt.touchAgain()).catch(() => {});
      this.busy--;
    }
  }

  /** In the open Menu, "Return to route" and its neighbours are in the "More" fold (menu-clean PAUSE_MORE): open it by touch. */
  async openMore() {
    const closed = await this.s.eval(() => { const d = document.querySelector('#options details.mc-pause-more'); return Boolean(d && !d.open); });
    if (closed) await this.tap('#options details.mc-pause-more > summary', { must: false });
  }

  /** A tap on the street beside a panel, as a player closes one that has no button for it. Returns the point, or null when the panel leaves no room. */
  async tapBeside(selector) {
    this.busy++;
    try {
      while (this.pumping) await sleep(5);
      await this.lift();
      const at = await this.s.eval((sel) => {
        const panel = document.querySelector(sel), stage = document.querySelector('canvas');
        for (let y = innerHeight * .5; y > 8; y -= 12) for (let x = innerWidth * .5; x > 8; x -= 12) {
          for (const [px, py] of [[x, y], [innerWidth - x, y], [x, innerHeight - y], [innerWidth - x, innerHeight - y]]) {
            const top = document.elementFromPoint(px, py);
            if (top && !panel?.contains(top) && (top === stage || top === document.body || top === document.documentElement)) return { x: px, y: py };
          }
        }
        return null;
      }, selector);
      if (at) { await this.send('touchStart', [['tap', at]]); await sleep(60); await this.send('touchEnd', [['tap', at]]); await sleep(120); }
      return at;
    } finally {
      await this.s.eval(() => window.__pt.touchAgain()).catch(() => {});
      this.busy--;
    }
  }

  /**
   * The bot is stuck and would press R. A touch player taps the Reset button when the game shows it, and
   * else opens Menu and taps "Return to route". Both are written down (the scenario's report counts them).
   */
  async reset(ask) {
    const view = await this.s.eval(() => { const h = document.getElementById('reset-hint'); return { hint: Boolean(h && !h.hidden), button: Boolean(h && !h.hidden && h.querySelector('button') && !h.querySelector('button').hidden) }; });
    const entry = { ...ask, t: this.s.last?.t ?? null, hint: view.hint, how: null };
    if (view.button) { await this.tap('#reset-hint button', { must: false }); entry.how = 'reset-button'; }
    else {
      await this.tap('#menu', { must: false });
      await this.openMore();
      const r = await this.tap('#recover', { must: false });
      entry.how = r.state === 'ok' ? 'menu-return-to-route' : 'none';
      if (await this.s.eval(() => !document.getElementById('options').hidden)) await this.tap('#menu', { must: false });
      await this.s.eval(([how]) => window.__pt.finding('touch-reset-no-button', { how }), [entry.how]);
    }
    this.resets.push(entry);
  }

  /**
   * The game's reset prompt: when it shows its Reset button and the car stands while the bot wants to go for
   * 3 s of game time, the touch player taps it (the big button in the middle of the screen asks for that).
   */
  async watchPrompt() {
    const v = this.s.last;
    if (!v?.ready) return;
    const want = v.bot?.goal && !['idle', 'brake'].includes(v.bot.goal) && (v.bot.input?.throttle ?? 0) > .1;
    if (!(v.extra?.touch?.resetHint && want && Math.abs(v.car.speed) < .5)) { this.promptSince = null; return; }
    if (this.promptSince === null || this.promptSince === undefined || v.t < this.promptSince) { this.promptSince = v.t; return; }
    if (v.t - this.promptSince < 3) return;
    this.promptSince = null;
    const look = await this.tap('#reset-hint button', { must: false });
    this.resets.push({ t: v.t, x: v.car.x, z: v.car.z, prompt: v.extra.touch.resetHint, how: look.state === 'ok' ? 'prompt-reset-button' : 'prompt-button-' + look.state });
  }

  /** The thumb rules for every control on screen now. Kept in this.layout; returns the problems. */
  async look(where, { ignore = [] } = {}) {
    const got = await this.s.eval(() => window.__pt.touchControls());
    const shown = got.controls.filter((c) => !ignore.some((re) => re.test(c.label)));
    // (a control in a panel that scrolls may be under the fold: its place on the screen does not count)
    const fixed = shown.filter((c) => !c.scroll);
    let problems = layoutProblems(fixed, got.viewport, got.safe);
    const scrolled = shown.filter((c) => c.scroll);
    problems.push(...layoutProblems(scrolled.filter((c) => c.rect.y + c.rect.height > 0 && c.rect.y < got.viewport.height), got.viewport, got.safe).filter((p) => ['too-small', 'text-cut', 'overlap', 'covered'].includes(p.rule)));
    if (got.scroll.y || got.scroll.x) problems.push({ label: 'page', rule: 'scrolled', detail: `the page is scrolled to ${got.scroll.x}, ${got.scroll.y}` });
    if (got.scroll.width > got.viewport.width + 1 || got.scroll.height > got.viewport.height + 1) problems.push({ label: 'page', rule: 'page-larger-than-screen', detail: `${got.scroll.width} x ${got.scroll.height} for a ${got.viewport.width} x ${got.viewport.height} screen` });
    if (got.zoom !== 1) problems.push({ label: 'page', rule: 'zoomed', detail: `scale ${got.zoom}` });
    const entry = { where, device: this.device, t: this.s.last?.t ?? null, controls: shown.map((c) => c.label), problems };
    this.layout.push(entry);
    if (this.s.o.film) await this.s.picture(`look-${String(this.layout.length).padStart(2, '0')}-${where.replace(/\W+/g, '-')}`); // (a run to look at by eye: every screen once)
    if (problems.length) {
      this.s.log(`layout ${this.device} ${where}: ${problems.map((p) => `${p.label} ${p.rule} (${p.detail})`).join('; ')}`);
      // (a layout defect is a finding, as a stuck car is: REPORT.md lists it; the step goes on)
      await this.s.eval(([device, where, problems]) => window.__pt.finding('touch-layout', { device, where, problems }), [this.device, where, problems.map((p) => `${p.label} ${p.rule} (${p.detail})`)]).catch((error) => this.errors.push('layout finding: ' + error.message));
    }
    return problems;
  }

  report() {
    return { device: this.device, unconfirmed: this.unconfirmed ?? 0, confirmMs: this.confirmMs ?? 0, timing: this.timing ?? null, taps: this.taps, layout: this.layout, resets: this.resets, errors: [...new Set(this.errors)].slice(0, 20) };
  }
}
