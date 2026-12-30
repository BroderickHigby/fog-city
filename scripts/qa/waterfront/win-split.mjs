#!/usr/bin/env node
// A study: which part of a program's time is the compiler's (that work goes on beside the page) and which its first draw (one after the other in the
// graphics process)? And is the compiler of this computer quicker or slower with the joined texts (waterfront/load-time/joined-pixels.mjs)?
//   ANGLE=d3d11-warp CHANNEL=chrome node scripts/qa/waterfront/win-split.mjs [ferry]
import { readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { joinPrograms } from '../../../waterfront/load-time/joined-pixels.mjs';
import { listOf } from '../../../waterfront/load-time/program-files.mjs';
import { readPrograms, SWITCH } from '../../../waterfront/load-time/program-list.mjs';
import { openBrowser } from './win-browser.mjs';

const start = process.argv[2] ?? 'ferry', most = Number(process.env.ONLY) || Infinity, all = JSON.parse(readFileSync(new URL('../../../waterfront/load-time/programs.json', import.meta.url), 'utf8'));
const list = listOf(all, start), programs = joinPrograms(readPrograms(list), { photo: list.photo }).slice(0, Math.min(list.photo, most));
const own = programs.map(({ vertex, pixel, first }) => ({ vertex, pixel, first })), joined = programs.map(({ vertex, pixel, first, made }) => (made ? { ...made, first } : { vertex, pixel, first }));
const HERE = 'if (why) throw new Error(why);\n    draw(program, { on, seed: \'one\', outputs: outputsOf(pixel) });';
const text = readFileSync(new URL('./joined-programs.page.js', import.meta.url), 'utf8').replace(/^(\/\/.*\n)+/, '');
if (!text.includes(HERE)) throw Error('the page script has changed');
const page = text.replace(HERE, 'if (why) throw new Error(why);\n    const linked = performance.now(); draw(program, { on, seed: \'one\', outputs: outputsOf(pixel) });\n    const drawn = performance.now(); draw(program, { on, seed: \'one\', outputs: outputsOf(pixel) });\n    window.__parts = [linked - from, drawn - linked, performance.now() - drawn];');
const s = (ms) => (ms / 1000).toFixed(2), sum = (its) => its.reduce((a, b) => a + b, 0);
async function inBrowser(work) { const { browser, chip } = await openBrowser(['--disable-gpu-shader-disk-cache']); try { return await work(await browser.newPage(), `${browser.version()}, ${chip}`); } finally { await browser.close(); } }

await inBrowser(async (tab, chip) => {
  await tab.evaluate(`(${page})(${JSON.stringify(SWITCH)})`);
  console.log(`== ${start}: ${programs.length} programs, ${cpus().length} cores (${cpus()[0]?.model.trim()}), ${chip}`);
  const parts = [];
  for (const one of own) parts.push(await tab.evaluate((p) => { window.__makePrograms([p]); return window.__parts; }, one));
  for (const [i, name] of ['compiled and linked', 'the first draw', 'the second draw'].entries()) {
    const slow = parts.map((p, n) => [p[i], n]).sort((a, b) => b[0] - a[0]);
    console.log(`  ${name}: ${s(sum(parts.map((p) => p[i])))} s, the middle one ${Math.round(slow[slow.length >> 1][0])} ms, the slowest ${slow.slice(0, 6).map(([ms, n]) => `${Math.round(ms)} (no. ${n})`).join(', ')}`);
  }
});
for (const [name, its] of [['own', own], ['joined', joined], ['own', own], ['joined', joined]]) {
  await inBrowser(async (tab) => {
    const { asked, half, whole, side } = await tab.evaluate(async (programs) => {
      const gl = document.createElement('canvas').getContext('webgl2'), side = gl.getExtension('KHR_parallel_shader_compile'), from = performance.now();
      const made = programs.map(({ vertex, pixel, first }) => {
        const program = gl.createProgram();
        for (const [kind, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, pixel]]) { const shader = gl.createShader(kind); gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader); }
        if (first) gl.bindAttribLocation(program, 0, first);
        gl.linkProgram(program);
        return program;
      }), asked = performance.now() - from;
      let left = made, half = 0;
      while (left.length) {
        left = left.filter((program) => !gl.getProgramParameter(program, side ? side.COMPLETION_STATUS_KHR : gl.LINK_STATUS) && side);
        if (!half && left.length <= made.length / 2) half = performance.now() - from;
        if (left.length) await new Promise((done) => setTimeout(done, 20));
      }
      return { asked, whole: performance.now() - from, side: Boolean(side), half };
    }, its.map(({ vertex, pixel, first }) => ({ vertex, pixel, first })));
    console.log(`  all at once, ${name} texts (${new Set(its.map(({ pixel }) => pixel)).size} pixel texts)${side ? '' : ', one after the other'}: asked for after ${s(asked)} s, half of them there after ${s(half)} s, all after ${s(whole)} s`);
  });
}
