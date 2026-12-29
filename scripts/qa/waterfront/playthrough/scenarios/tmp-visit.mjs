// Temporary (2026-12-29): the plain first page (no perf=1). The city loads behind the menu (#750) in the joined game (#688 and others).
// PT_PRESS_AFTER: seconds after the page stands, or "ready" (once the city is ready behind the menu), or "options" (by the Options view).
import { StepFailed } from '../session.mjs';
const PRESS = process.env.PT_PRESS_AFTER ?? '0';
const STATE = `(() => { const body = document.body.classList, info = window.__waterfrontStatus?.() ?? null, root = document.documentElement.classList; let c = null; try { c = window.__fcCurtain?.info(); } catch {}
  const b = document.querySelector('#early-race'), q = document.querySelector('#sticky-intro-race');
  return { mode: info?.mode ?? null, choosing: Boolean(document.querySelector('#intro.choosing #early-race')), photo: root.contains('loading-photo'), phase: c?.phase ?? null, waits: c?.waits ?? null,
    ready: body.contains('city-ready'), shown: body.contains('city-shown'), playing: body.contains('playing'), start: b ? b.textContent + (b.checkVisibility() ? '' : ' (hidden)') : null, menuStart: q ? q.textContent.trim() + (q.checkVisibility() ? '' : ' (hidden)') : null,
    links: window.__links ? { linked: window.__links.linked, readUnlinked: window.__links.readUnlinked.length, usedUnlinked: window.__links.usedUnlinked.length, blindDraws: window.__links.drew } : null, made: window.__fcReadyMade?.stats ? { early: window.__fcReadyMade.stats.early, met: window.__fcReadyMade.stats.met, other: window.__fcReadyMade.stats.other, drawn: window.__fcReadyMade.stats.drawn } : null,
    race: ((m) => (!m ? null : m[1] === '0:00.0' ? 'grid' : 'racing'))(info?.mode === 'driver' ? document.body.innerText.match(/(\\d+:\\d\\d\\.\\d) ·/) : null), bar: document.getElementById('load-bar')?.value ?? null, search: location.search, failed: Boolean(document.getElementById('game-recovery')?.open) }; })()`;
export const scenario = {
  id: 'tmp-visit', viewport: { width: 800, height: 450 }, title: 'Temporary: the first page, the city behind the menu', query: {}, task: 'keep 16', minutes: 22,
  async run(s) {
    await s.step(`First page, press after ${PRESS}, driving`, async () => {
      s.context = await s.browser.newContext({ viewport: s.o.viewport, deviceScaleFactor: 1 });
      s.page = await s.context.newPage();
      // (PT_LINK_MS: this browser has no KHR_parallel_shader_compile, so the list of ready programs stays off. Say it is there, as in the owner's
      // Chrome: a program is linked so many ms after it was sent, one after the other; of one that was never sent it says "ready", as Chrome does)
      await s.page.addInitScript((ms) => { if (!ms) return; const P = WebGL2RenderingContext.prototype, DONE = 0x91b1, done = new WeakMap(); let free = 0;
        const ext = P.getExtension; P.getExtension = function (name) { return name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: DONE } : ext.call(this, name); };
        const link = P.linkProgram; P.linkProgram = function (p) { free = Math.max(free, performance.now()) + ms; done.set(p, free); return link.call(this, p); };
        const get = P.getProgramParameter; P.getProgramParameter = function (p, what) { return what === DONE ? !done.has(p) || performance.now() >= done.get(p) : get.call(this, p, what); };
      }, Number(process.env.PT_LINK_MS ?? 0));
      // (which programs does three.js read or use before the browser has linked them? Such a one draws nothing for ever)
      await s.page.addInitScript(() => { const P = WebGL2RenderingContext.prototype, linked = new WeakSet(), T = (window.__links = { linked: 0, readUnlinked: [], usedUnlinked: [], drew: 0 });
        const link = P.linkProgram; P.linkProgram = function (p) { linked.add(p); T.linked++; return link.call(this, p); };
        const get = P.getProgramParameter; P.getProgramParameter = function (p, what) { if ((what === 0x8b86 || what === 0x8b89) && !linked.has(p)) { p.__blind = true; T.readUnlinked.push(Math.round(performance.now())); } return get.call(this, p, what); };
        const use = P.useProgram; let now = null; P.useProgram = function (p) { now = p; if (p && !linked.has(p)) T.usedUnlinked.push(Math.round(performance.now())); return use.call(this, p); };
        for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const own = P[name]; P[name] = function (...a) { if (now?.__blind) T.drew++; return own.apply(this, a); }; }
      });
      // (PT_PRESS_AFTER=first: Enter in the page itself, one task after the menu's first picture, when the city behind it is not complete yet)
      if (PRESS === 'first') await s.page.addInitScript(() => { const look = new MutationObserver(() => { if (!document.body?.classList.contains('city-shown')) return; look.disconnect();
        setTimeout(() => { const b = document.querySelector('#early-race'); window.__first = { at: Math.round(performance.now()), text: b?.textContent ?? null };
          (b ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); window.__first.photo = document.documentElement.classList.contains('loading-photo'); window.__first.shown = document.body.classList.contains('city-shown'); window.__first.mode = window.__waterfrontStatus?.()?.mode ?? null; }, 0); });
        document.addEventListener('DOMContentLoaded', () => look.observe(document.body, { attributes: true, attributeFilter: ['class'] })); });
      const errors = [];
      s.page.on('pageerror', (e) => { errors.push(e.message.slice(0, 200)); s.log('page error', e.message.slice(0, 300)); });
      const url = new URL(s.o.url); url.search = process.env.PT_QUERY ?? '';
      const t0 = Date.now(), at = () => +((Date.now() - t0) / 1000).toFixed(1);
      const look = () => s.page.evaluate((code) => (0, eval)(code), STATE);
      const shot = async (name) => { try { await s.page.screenshot({ path: `${s.o.out}/visit-${name}.jpg`, type: 'jpeg', quality: 80, timeout: 170000 }); } catch (e) { s.log('no picture', name, String(e).slice(0, 120)); } };
      await s.page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
      let gap = 0, gapAt = 0, was = ''; const gaps = [], times = {};
      // (a real mouse press at the button's middle; the locator's own click waits for two still pictures, seconds each here)
      const press = async (sel) => { const a = Date.now(), box = await s.page.evaluate((q) => { const e = [...document.querySelectorAll(q)].find((b) => b.checkVisibility()); if (!e) return null; const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y); return { x, y, on: e.contains(top), top: top?.id || top?.className || null }; }, sel); if (!box?.on) throw new StepFailed(`The button ${sel} is not free`, { box, v: await look() }); await s.page.mouse.click(box.x, box.y); s.log('pressed', sel, `answered after ${((Date.now() - a) / 1000).toFixed(1)} s`); };
      const watch = async (until, seconds) => {
        for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
          const a = Date.now(), v = await look(), took = Date.now() - a;
          if (took > 900) gaps.push([at(), +(took / 1000).toFixed(1)]);
          if (took > gap) { gap = took; gapAt = at(); }
          const k = [v.mode, v.photo, v.phase, v.waits, v.ready, v.shown, v.start, v.menuStart, v.race, v.search].join(); if (k !== was) { was = k; s.log('state at', at(), JSON.stringify(v)); }
          for (const [name, on] of Object.entries({ standsS: v.choosing, readyS: v.ready, shownS: v.shown, photoS: v.photo, drivingS: v.mode === 'driver' && !v.photo, racingS: v.race === 'racing' })) if (on) times[name] ??= at();
          if (v.failed) throw new StepFailed('The game says that it did not start', { v, times, errors });
          if (until(v)) return v;
          await new Promise((r) => setTimeout(r, 200));
        }
        return null;
      };
      if (!await watch((v) => v.choosing, 40)) throw new StepFailed('No start menu', { v: await look() });
      await shot('menu');
      if (PRESS === 'ready' || PRESS === 'options') { if (!await watch((v) => v.ready, 260)) throw new StepFailed('The city was not ready behind the menu', { v: await look(), times, errors }); await watch((v) => v.shown, 60); await shot('ready-behind-menu'); }
      else if (PRESS === 'first') { if (!await watch((v) => v.mode === 'driver', 260)) throw new StepFailed('The press in the page did nothing', { v: await look(), first: await s.page.evaluate(() => window.__first ?? null) }); s.log('FIRST', JSON.stringify(await s.page.evaluate(() => window.__first ?? null))); await shot('after-first-press'); }
      else await watch(() => false, Number(PRESS));
      const before = await look();
      if (PRESS === 'options') { await press('#start-options'); await new Promise((r) => setTimeout(r, 1500)); await shot('options'); await s.page.keyboard.press('Escape'); await new Promise((r) => setTimeout(r, 1000)); await shot('back'); s.log('back', JSON.stringify(await look())); }
      times.pressedS = at();
      if (PRESS !== 'first') await press('#intro :is(#early-race, #sticky-intro-race)');
      const drove = await watch((v) => v.mode === 'driver' && !v.photo, 260);
      await shot('driving');
      const raced = await watch((v) => v.race === 'racing', 60); await watch(() => false, 6);
      await shot('racing');
      const end = await look(), detail = { times, afterPressS: drove ? +(times.drivingS - times.pressedS).toFixed(1) : null, longestS: gap / 1000, gapAt, gaps: gaps.slice(0, 20), before, end, errors };
      s.log('RESULT', JSON.stringify(detail));
      if (!drove || !raced || errors.length) throw new StepFailed(!drove ? 'No drive after the press' : !raced ? 'No race after the press' : 'Errors in the page', detail);
      return detail;
    });
  },
};
