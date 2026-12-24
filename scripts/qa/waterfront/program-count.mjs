// Counts the GPU programs (shaders) that a start of a built game asks for, and how many of them a draw ever uses.
//   node scripts/qa/waterfront/program-count.mjs --dist <folder of node waterfront/build.mjs> [--phone] [--query "opening=1"] [--after 30]
// A program costs 0.1 to 0.2 s of processor time the first time a machine builds it, so one that is asked for before
// the menu and never drawn makes the first start longer for nothing. (2026-12-24: 201 of the 331 before the menu of
// a phone were such: they were built before the scene had its fog. The counts to expect are in the PR of that day.)
// The software renderer of a build machine does not link in the background, so the page is told that it does:
// the game then takes the way it takes on a real graphics chip. Times from here mean nothing; the counts do.
import { chromium } from '@playwright/test';
import { serveDir } from '../../serve-waterfront.mjs';

const args = process.argv.slice(2);
const option = (name, value) => (args.includes('--' + name) ? args[args.indexOf('--' + name) + 1] : value);
const dist = option('dist', 'dist'), query = option('query', ''), after = Number(option('after', 30)), port = 4400 + Math.floor(Math.random() * 400);

const server = await serveDir(dist, port, { gzip: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext(args.includes('--phone')
  ? { viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' }
  : { viewport: { width: 1100, height: 620 } });
const page = await context.newPage();
await page.addInitScript(() => {
  const COMPLETION_STATUS = 0x91B1, gl = WebGL2RenderingContext.prototype, sources = new WeakMap(), programs = (window.__programs = []);
  const { shaderSource, attachShader, linkProgram, useProgram, getExtension, getProgramParameter } = gl;
  gl.shaderSource = function (shader, text) { if (text) sources.set(shader, text); return shaderSource.call(this, shader, text); };
  gl.attachShader = function (program, shader) { (program.__shaders ??= []).push(shader); return attachShader.call(this, program, shader); };
  gl.linkProgram = function (program) {
    const text = (program.__shaders ?? []).map((shader) => sources.get(shader) ?? '').join('\n');
    program.__count = { step: window.__fcLoad?.info?.().detail?.marks?.at(-1)?.[0] ?? 'before', menu: document.body?.classList.contains('city-ready') ?? false,
      name: (/#define SHADER_NAME (.+)/.exec(text) ?? /#define SHADER_TYPE (.+)/.exec(text))?.[1] ?? '', used: null };
    programs.push(program.__count);
    return linkProgram.call(this, program);
  };
  gl.useProgram = function (program) { if (program?.__count) program.__count.used ??= performance.now(); return useProgram.call(this, program); };
  gl.getExtension = function (name) { return name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: COMPLETION_STATUS } : getExtension.call(this, name); };
  gl.getProgramParameter = function (program, what) { return what === COMPLETION_STATUS ? true : getProgramParameter.call(this, program, what); };
});
await page.goto(`http://127.0.0.1:${port}/?${query}`, { waitUntil: 'commit' });
await page.waitForFunction(() => document.body?.classList.contains('city-ready'), null, { timeout: 240_000 });
const menuAt = await page.evaluate(() => performance.now());
await page.waitForTimeout(after * 1000);
const programs = await page.evaluate(() => window.__programs);
await browser.close();
server.close?.();

const ahead = programs.filter((program) => !program.menu), unused = ahead.filter((program) => program.used === null);
const steps = new Map();
for (const program of programs) {
  const key = `${program.step}${program.menu ? ' (menu)' : ''}`, row = steps.get(key) ?? { asked: 0, drawn: 0 };
  row.asked++; if (program.used !== null) row.drawn++;
  steps.set(key, row);
}
console.table(Object.fromEntries(steps));
console.log(JSON.stringify({ beforeMenu: ahead.length, firstPicture: ahead.filter((program) => program.used !== null && program.used <= menuAt + 1000).length, neverDrawn: unused.length, all: programs.length }));
if (args.includes('--names')) console.log(unused.map((program) => program.name).sort().join('\n'));
process.exit(0);
