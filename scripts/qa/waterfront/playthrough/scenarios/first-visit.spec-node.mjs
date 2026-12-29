// The robot of the first page (first-visit.mjs): what it counts as a fault, and its eyes in a real browser on a small page.
// The two browser tests take the machine's own Chrome where Playwright's is not installed, as on GitHub at that moment (../spec-browser.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { browserOr } from '../spec-browser.mjs';
import { earlyStartFaults, lateStartFaults, pictureFaults, pressAtFirstPicture, programFaults, sceneryApart, slowPrograms, watchStart } from './first-visit.mjs';

const pressed = { at: 100, button: 'Start race', complete: false, photo: true }, good = { pressed, photo: [[1, false], [100, true], [900, false]], behind: [], counted: 950, ran: 4000 };

test('a start before the city is complete: the photo comes, and the race counts when it is gone', () => {
  assert.deepEqual(earlyStartFaults(good), []);
  assert.match(earlyStartFaults({ ...good, pressed: null }).join(), /no "Start race"/);
  assert.match(earlyStartFaults({ ...good, pressed: { ...pressed, photo: false } }).join(), /no loading photo/);
  assert.deepEqual(earlyStartFaults({ ...good, pressed: { ...pressed, photo: false, complete: true }, photo: [[1, false]], counted: 150 }), [], 'a complete city needs no photo');
  assert.match(earlyStartFaults({ ...good, pressed: { ...pressed, photo: false, complete: null } }).join(), /did not say whether the city was complete/, 'a check that knows nothing does not pass');
  assert.match(earlyStartFaults({ ...good, behind: [[300, '3']], counted: 300 }).join(), /"3" while the loading photo still stood.*0\.6 s before the photo was gone/);
  assert.match(earlyStartFaults({ ...good, counted: null, ran: null }).join(), /never counted down; ?|never ran/);
});

test('a start in a complete city: no photo comes, and none stands before a race that counts', () => {
  const none = { photo: [[1, false]], behind: [] }, came = { photo: [[1, false], [200, true], [900, false]], behind: [] };
  assert.deepEqual(lateStartFaults({ ...none, complete: true }), []);
  assert.match(lateStartFaults({ ...came, complete: true }).join(), /photo came although the city was complete/);
  assert.deepEqual(lateStartFaults({ ...came, complete: false }), [], 'a machine that is too slow for a complete city: the photo is right');
  assert.match(lateStartFaults({ ...came, complete: false, behind: [[300, '3']] }).join(), /"3" while the loading photo still stood/);
});

test('graphics programs that are read or drawn before they were sent are faults, and so is a visit that made none', () => {
  assert.deepEqual(programFaults({ sent: 384, readEarly: 0, blindDraws: 0 }), []);
  assert.equal(programFaults({ sent: 384, readEarly: 92, blindDraws: 2952 }).length, 2);
  assert.match(programFaults({ sent: 3, readEarly: 0, blindDraws: 0 }).join(), /only 3/);
});

test('a countdown that looks different is a fault, and so is one without a picture', () => {
  assert.deepEqual([pictureFaults(0), pictureFaults(1.4)], [[], []]);
  assert.match(pictureFaults(41.8).join(), /41\.8 percent.*not drawn/);
  for (const none of [null, undefined, 'not compared']) assert.equal(pictureFaults(none).length, 1);
});

const PAGE = `data:text/html,${encodeURIComponent(`<!doctype html><body><div id="intro" class="choosing"><button id="early-race">Start race</button></div>
<button id="race-status"><span id="race-clock"></span></button><div id="race-count" hidden></div><canvas></canvas>`)}`;

test('its eyes in a browser: the press, the photo, the count behind it, and a program that is used too early', async (t) => {
  const browser = await browserOr(t);
  if (!browser) return;
  try {
    const page = await browser.newPage();
    await page.addInitScript(slowPrograms, 40);
    await page.addInitScript(watchStart);
    await page.addInitScript(pressAtFirstPicture, '#early-race, #sticky-intro-race');
    await page.goto(PAGE);
    const start = await page.evaluate(async () => {
      const root = document.documentElement.classList, count = document.getElementById('race-count'), turn = () => new Promise((r) => setTimeout(r, 20));
      const city = { cityReady: false, waitingFor: 'files' }, says = [window.__complete()]; // (no word from the game yet)
      window.__airPerf = { info: () => { throw new ReferenceError('a part of the game is not made yet'); } }; says.push(window.__complete());
      window.__airPerf = { info: () => ({ ready: city }) };
      document.getElementById('early-race').addEventListener('keydown', (e) => { if (e.key === 'Enter') root.add('loading-photo'); });
      document.body.classList.add('city-shown'); await turn(); // (the menu's first picture)
      document.getElementById('race-clock').textContent = '0:00.0 · 3.0 mi'; await turn();
      const quiet = structuredClone(window.__start);
      count.textContent = '3'; count.hidden = false; await turn(); // (the fault: it counts behind the photo)
      root.add('loading-photo-out'); root.remove('loading-photo'); await turn();
      root.remove('loading-photo-out'); await turn();
      count.hidden = true; document.getElementById('race-clock').textContent = '0:01.5 · 3.0 mi'; await turn();
      says.push(window.__complete()); city.waitingFor = null; says.push(window.__complete()); city.waitingFor = 'shaders'; city.cityReady = true; says.push(window.__complete());
      return { quiet, end: window.__start, says };
    });
    assert.deepEqual([start.quiet.pressed.button, start.quiet.pressed.photo, start.quiet.pressed.complete, start.quiet.counted, start.quiet.behind], ['Start race', true, false, null, []]);
    assert.deepEqual(start.says, [null, null, false, true, true], 'complete as main.js asks it for the photo, and no word before the game stands');
    assert.deepEqual(start.end.photo.map(([, on]) => on), [false, true, false]);
    assert.equal(start.end.behind[0][1], '3');
    assert.ok(start.end.ran > start.end.photo.at(-1)[0]);
    assert.equal(earlyStartFaults(start.end).length, 2);

    const programs = await page.evaluate(async () => {
      const gl = document.querySelector('canvas').getContext('webgl2');
      if (!gl) return null;
      const ext = gl.getExtension('KHR_parallel_shader_compile'), make = (send) => {
        const p = gl.createProgram();
        for (const [type, text] of [[gl.VERTEX_SHADER, 'void main(){gl_Position=vec4(0.);}'], [gl.FRAGMENT_SHADER, 'void main(){gl_FragColor=vec4(1.);}']]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); }
        if (send) gl.linkProgram(p);
        return p;
      }, done = (p) => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR), sent = make(true), never = make(false), first = done(sent), wrong = done(never);
      await new Promise((r) => setTimeout(r, 80));
      const later = done(sent);
      gl.getProgramParameter(sent, gl.ACTIVE_UNIFORMS); gl.useProgram(sent); gl.drawArrays(gl.TRIANGLES, 0, 3);
      const before = { ...window.__programs };
      gl.getProgramParameter(never, gl.ACTIVE_UNIFORMS); gl.useProgram(never); gl.drawArrays(gl.TRIANGLES, 0, 3);
      return { first, wrong, later, before, after: { ...window.__programs } };
    });
    if (!programs) { t.diagnostic('this browser has no WebGL 2: the programs are not looked at'); return; }
    assert.deepEqual([programs.first, programs.wrong, programs.later], [false, true, true], 'ready after its time; one that was never sent counts as ready, as in Chrome');
    assert.deepEqual(programs.before, { sent: 1, readEarly: 0, blindDraws: 0 });
    assert.deepEqual(programs.after, { sent: 1, readEarly: 1, blindDraws: 1 });
  } finally { await browser.close(); }
});

test('two pictures of the countdown: other cars, people and numbers count for nothing, a wall that is not there does', async (t) => {
  const browser = await browserOr(t);
  if (!browser) return;
  const dir = mkdtempSync(path.join(tmpdir(), 'first-visit-'));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), box = (color, x, y, w, h) => `<i style="background:${color};left:${x}px;top:${y}px;width:${w}px;height:${h}px"></i>`;
    const picture = async (name, ...boxes) => {
      await page.setContent(`<style>body{margin:0;background:#8fb4d9}i{position:absolute}</style>${boxes.join('')}`);
      const file = path.join(dir, name + '.jpg');
      await page.screenshot({ path: file, type: 'jpeg', quality: 80 });
      return file;
    };
    const wall = box('#cfc9bd', 800, 150, 480, 180), road = box('#3d3d42', 0, 330, 1280, 390);
    const first = await picture('first', wall, road, box('#c33', 900, 420, 300, 200), box('#fc6', 600, 190, 60, 100));
    const apart = async (second) => sceneryApart(first, second, () => browserOr(t));
    assert.equal(await apart(await picture('others', wall, road, box('#2a8', 100, 420, 300, 200), box('#fff', 610, 200, 40, 90))), 0);
    const missing = await apart(await picture('no-wall', road, box('#c33', 900, 420, 300, 200)));
    assert.ok(missing > 25 && missing < 40, `without the wall ${missing} percent`);
  } finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
});
