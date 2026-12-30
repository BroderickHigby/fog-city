#!/usr/bin/env node
// A study: a first visit to the live site (or a built one) in a browser of this computer, as a player of Windows has it: does the game start, how
// long does it take from the press to the drive, what does the browser say, and what does the player see? Pictures go into the log as text.
//   ANGLE=d3d11-warp CHANNEL=chrome GPU="ANGLE (Intel, ...)" node scripts/qa/waterfront/win-visit.mjs [https://fogcity.fun/]
import { openBrowser } from './win-browser.mjs';

const { GPU = '', NAME = 'visit' } = process.env, url = process.argv[2] ?? 'https://fogcity.fun/';
const number = (name, or) => Number(process.env[name] ?? or), WAIT_MS = number('WAIT_MS', 1000), LIMIT_MS = number('LIMIT_S', 420) * 1000, DRIVE_MS = number('DRIVE_S', 45) * 1000;
const [width, height] = (process.env.SIZE ?? '960x540').split('x').map(Number), started = Date.now(), at = () => ((Date.now() - started) / 1000).toFixed(1);
const say = (text) => console.log(`${NAME} ${at()} ${text}`);
const { browser, chip, way } = await openBrowser();
say(`${browser.version()} draws with ${chip} (${way || 'its own way'})`);
let shots = 0;
try {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage(), said = new Map();
  const heard = (text) => { const short = text.replace(/\s+/g, ' ').slice(0, 900); if (!said.has(short)) say('SAYS ' + short); said.set(short, (said.get(short) ?? 0) + 1); };
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) heard(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => heard(`page error: ${e.message}`));
  page.on('crash', () => say('THE PAGE CRASHED'));
  page.on('requestfailed', (r) => { if (new URL(r.url()).host === new URL(url).host) heard(`no answer: ${new URL(r.url()).pathname} ${r.failure()?.errorText}`); });
  // (the level goes by the name of the graphics chip; this computer has none)
  await page.addInitScript((gpu) => {
    if (!gpu) return;
    for (const type of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
      const own = type?.prototype.getParameter;
      if (own) type.prototype.getParameter = function (what) { return what === 0x9246 ? gpu : own.call(this, what); };
    }
  }, GPU);
  // (the game asks for no log of its graphics programs: a refused one would only be a thing that nobody sees. All of them are looked at in the end)
  await page.addInitScript(() => {
    const made = window.__madePrograms = [], { linkProgram } = window.WebGL2RenderingContext.prototype;
    window.WebGL2RenderingContext.prototype.linkProgram = function (program) { made.push([this, program, performance.now()]); return linkProgram.call(this, program); };
  });
  const programs = () => page.evaluate(() => {
    let gone = 0; const refused = [], open = [];
    for (const [i, [gl, program]] of window.__madePrograms.entries()) {
      if (gl.isContextLost() || !gl.isProgram(program)) { gone++; continue; }
      if (gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
      const shaders = gl.getAttachedShaders(program) ?? [], text = shaders.map((s) => gl.getShaderSource(s)).at(-1) ?? '';
      refused.push(`no. ${i} (${/#define SHADER_NAME (\S+)/.exec(text)?.[1] ?? '?'}, ${text.length} letters): ${[gl.getProgramInfoLog(program), ...shaders.map((s) => gl.getShaderInfoLog(s))].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 500)}`);
    }
    return { made: window.__madePrograms.length, gone, refused: refused.length, first: refused.slice(0, 12) };
  });
  const shot = async (name) => {
    try {
      const text = (await page.screenshot({ type: 'jpeg', quality: 55, timeout: 90000 })).toString('base64'), n = ++shots;
      say(`PICTURE ${n} ${name}: ${Math.round(text.length / 1024)} KB`);
      for (let i = 0; i < text.length; i += 6000) console.log(`#${NAME}#${n}#${name}#${text.slice(i, i + 6000)}`);
    } catch (error) { say(`no picture of ${name}: ${error.message.split('\n')[0]}`); }
  };
  await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
  const button = page.locator('#intro.choosing #early-race');
  await button.waitFor({ timeout: 90000 });
  say('the start menu stands');
  say('chip: ' + JSON.stringify(await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: false }), known = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && { named: gl.getParameter(known?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER), says: gl.getParameter(gl.VERSION), side: Boolean(gl.getExtension('KHR_parallel_shader_compile')), units: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory };
  })));
  await page.waitForTimeout(WAIT_MS);
  await shot('menu');
  const from = Date.now();
  await button.click({ timeout: 60000 });
  say('Start race is pressed');
  const facts = () => page.evaluate(() => ({ body: document.body.className, status: (({ mode, speed, quality } = {}) => ({ mode, speed, quality }))(window.__waterfrontStatus?.()), marks: window.__fcLoad?.info?.().detail?.marks?.map(([n, t]) => `${n} ${(t / 1000).toFixed(1)}`).join(', '), recovery: document.getElementById('game-recovery')?.open ? document.getElementById('recovery-message')?.textContent : null }));
  const drives = await page.waitForFunction(() => (document.getElementById('game-recovery')?.open ? 'STOPS: ' + document.getElementById('recovery-message').textContent
    : document.body.classList.contains('city-shown') && window.__waterfrontStatus?.().mode === 'driver' ? 'drives' : false), null, { timeout: LIMIT_MS, polling: 200 }).then((h) => h.jsonValue(), (e) => 'DOES NOT DRIVE: ' + e.message.split('\n')[0]);
  say(`${drives} ${((Date.now() - from) / 1000).toFixed(1)} s after the press`);
  say(JSON.stringify(await facts()));
  await shot('first look');
  await page.keyboard.down('ArrowUp');
  const frames = await page.evaluate((ms) => new Promise((done) => {
    const gaps = []; let last = performance.now(); const end = last + ms;
    requestAnimationFrame(function frame(now) { gaps.push(now - last); last = now; if (now < end) requestAnimationFrame(frame); else done({ pictures: gaps.length, over500: gaps.filter((g) => g > 500).length, longest: Math.round(Math.max(...gaps)) }); });
  }), DRIVE_MS).catch((error) => String(error).slice(0, 200));
  await page.keyboard.up('ArrowUp');
  say(`${DRIVE_MS / 1000} s of driving: ${JSON.stringify(frames)}`);
  await shot('after the drive');
  const whole = await page.waitForFunction(() => (document.getElementById('game-recovery')?.open ? 'STOPS: ' + document.getElementById('recovery-message').textContent
    : window.__fcLoad?.info?.().detail?.marks?.some(([n]) => n === 'full-world-done') ? 'the whole city is in' : false), null, { timeout: 240000, polling: 1000 }).then((h) => h.jsonValue(), (e) => 'the city is not whole: ' + e.message.split('\n')[0]);
  say(whole);
  await page.waitForTimeout(15000);
  say(JSON.stringify(await facts()));
  await shot('whole city');
  say('graphics programs of the whole visit: ' + JSON.stringify(await programs().catch((e) => String(e).slice(0, 300))));
  say(`END ${JSON.stringify({ drives, whole, said: said.size })}`);
  for (const [text, n] of said) if (n > 1) say(`  said ${n} times: ${text.slice(0, 160)}`);
} catch (error) { say('FAULT ' + String(error).slice(0, 400)); process.exitCode = 1; }
await browser.close().catch(() => {});
