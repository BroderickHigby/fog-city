#!/usr/bin/env node
// A study: how long this computer takes to make the graphics programs that the loading photo waits for, one after the other and side by side, and
// which of them it cannot make. Windows has another compiler for them (Direct3D's) than all computers that have been looked at so far.
//   ANGLE=d3d11-warp CHANNEL=chrome node scripts/qa/waterfront/win-programs.mjs [ferry,market]
import { readFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { listOf } from '../../../waterfront/load-time/program-files.mjs';
import { readPrograms, SWITCH } from '../../../waterfront/load-time/program-list.mjs';
import { openBrowser } from './win-browser.mjs';

const { ANGLE = 'swiftshader' } = process.env, only = Number(process.env.ONLY) || Infinity;
const all = JSON.parse(readFileSync(new URL('../../../waterfront/load-time/programs.json', import.meta.url), 'utf8')), starts = process.argv[2]?.split(',') ?? ['ferry'];
const page = readFileSync(new URL('./joined-programs.page.js', import.meta.url), 'utf8').replace(/^(\/\/.*\n)+/, '');
const s = (ms) => (ms / 1000).toFixed(2);
console.log(`${cpus().length} cores (${cpus()[0]?.model.trim()}), ${(totalmem() / 2 ** 30).toFixed(0)} GB, --use-angle=${ANGLE}`);

async function inBrowser(work) {
  const { browser, chip } = await openBrowser(['--disable-gpu-shader-disk-cache']);
  try {
    const tab = await browser.newPage(), said = new Map();
    tab.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) said.set(m.text().slice(0, 300), (said.get(m.text().slice(0, 300)) ?? 0) + 1); });
    await work(tab, browser, chip);
    for (const [text, n] of [...said].slice(0, 12)) console.log(`  the browser says (${n} times): ${text}`);
  } finally { await browser.close(); }
}

for (const start of starts) {
  const list = listOf(all, start), programs = readPrograms(list).slice(0, Math.min(list.photo, only));
  await inBrowser(async (tab, browser, chip) => {
    await tab.evaluate(`(${page})(${JSON.stringify(SWITCH)})`);
    console.log(`\n== ${start}: ${programs.length} programs that the photo waits for, ${browser.version()}, ${chip}`);
    const limits = await tab.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); return Object.fromEntries(['MAX_TEXTURE_IMAGE_UNITS', 'MAX_VERTEX_TEXTURE_IMAGE_UNITS', 'MAX_VARYING_VECTORS', 'MAX_VERTEX_UNIFORM_VECTORS', 'MAX_FRAGMENT_UNIFORM_VECTORS', 'MAX_TEXTURE_SIZE', 'MAX_SAMPLES'].map((n) => [n, gl.getParameter(gl[n])])); });
    console.log('  ' + Object.entries(limits).map(([n, v]) => `${n} ${v}`).join(', '));
    const times = [], bad = [];
    for (const [i, { vertex, pixel, first }] of programs.entries()) {
      const { ms, why } = await tab.evaluate((one) => { const from = performance.now(); try { return { ms: window.__makePrograms([one])[0] }; } catch (error) { return { ms: performance.now() - from, why: error.message }; } }, { vertex, pixel, first });
      times.push(ms);
      if (why) bad.push([i, why]);
      if (i % 50 === 49) console.log(`  ... ${i + 1} after ${s(times.reduce((a, b) => a + b, 0))} s`);
    }
    const slow = times.map((ms, i) => [ms, i]).sort((a, b) => b[0] - a[0]), name = (i) => /#define SHADER_NAME (\S+)|SHADER_TYPE (\S+)/.exec(programs[i].pixel)?.slice(1).find(Boolean) ?? '?';
    console.log(`  one after the other, first picture included: ${s(times.reduce((a, b) => a + b, 0))} s; the middle one ${s(slow[slow.length >> 1][0])} s; the slowest ${slow.slice(0, 8).map(([ms, i]) => `${s(ms)} (no. ${i}, ${name(i)}, ${programs[i].pixel.length} letters)`).join(', ')}`);
    console.log(bad.length ? `  FAIL: ${bad.length} programs cannot be made` : '  pass: all of them can be made');
    for (const [i, why] of bad.slice(0, 12)) console.log(`     no. ${i} (${name(i)}): ${why.replace(/\s+/g, ' ').slice(0, 700)}`);
  });
  await inBrowser(async (tab) => {
    const { asked, whole, side, half } = await tab.evaluate(async (programs) => {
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
    }, programs.map(({ vertex, pixel, first }) => ({ vertex, pixel, first })));
    console.log(`  all at once${side ? ' (side by side)' : ' (this browser makes one after the other)'}: asked for after ${s(asked)} s, half of them there after ${s(half)} s, all after ${s(whole)} s`);
  });
}
