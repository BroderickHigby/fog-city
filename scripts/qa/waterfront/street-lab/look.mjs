// Pictures of a street event in the street lab, at the size of a phone held sideways.
//
//   node scripts/qa/waterfront/street-lab/look.mjs --kind bowling --out /tmp/looks
//     --street "Folsom St"  --seed 1  --mph 35      where and how fast the car drives (a street's name as in roads.json)
//     --lead 110                begins it so many metres ahead (else as far as the game would)
//     --seconds 14 --every 1    a picture each second for 14 s   --from 5   from then on
//     --size 844x390  --dpr 2   --models   the game's own cars   --high   with shadows
//     --aim coins               the driver steers for what the event's info().aim says ({ x, z, mph })
// Prints what happened beside each picture: distance, speed, the event's info, draw calls.
//
//   node scripts/qa/waterfront/street-lab/look.mjs --mission bomb --at -2,-1.5,0.5,6 --out /tmp/looks
//     a mission from its start card on, with its own screen and the player's own car: a picture at each of these seconds (0 is "GO!")
//     --spot 0  --mph 75  --driver bold (or fighting, tailing, slow, stand)  --stage 2  --seed 1
//     --eye 3,1.4,2             the camera this far from the car (m right of it, up, ahead) and looks at it, for a look from near
//     --of target               the same, but round what the mission's arrow points at
//     --ordinary                a second picture of each moment with the ordinary chase camera, to compare with the high one
//     --car longshore-roadster  another car of the player's (waterfront/vehicle.js SPORTS_RIDES, or taxi)
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name, def = null) => { const i = process.argv.indexOf('--' + name); return i < 0 ? def : process.argv[i + 1]; }, has = (name) => process.argv.includes('--' + name);
const kind = arg('kind', 'bowling'), out = arg('out', '/tmp/street-looks'), [width, height] = arg('size', '844x390').split('x').map(Number);
const root = new URL('../../../../', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const server = await createServer({ root, configFile: root + 'vite.config.ts', logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false }, optimizeDeps: { entries: ['scripts/qa/waterfront/street-lab/index.html'] } });
await server.listen();
const base = 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(arg('dpr', 1)) });
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message)); page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GL Driver')) console.log('[' + m.type() + ']', m.text().slice(0, 300)); });
  const mission = arg('mission');
  if (mission) {
    await page.goto(`${base}/scripts/qa/waterfront/street-lab/index.html?events=off&mission=${mission}&car=${arg('car', '')}${has('models') ? '&models=1' : ''}${has('high') ? '&quality=high' : ''}`);
    await page.waitForFunction('window.labReady', null, { timeout: 60000 });
    await page.evaluate((o) => lab.begin(o), { spot: Number(arg('spot', 0)), mph: Number(arg('mph', 75)), driver: arg('driver', 'bold'), stage: Number(arg('stage', 0)), seed: Number(arg('seed', 1)) });
    const eye = arg('eye')?.split(',').map(Number) ?? null;
    for (const t of arg('at', '-2,0.5,4,8').split(',').map(Number)) {
      const s = await page.evaluate(({ t, eye, of }) => {
        let s = lab.go(0);
        while (s.id && s.t < t && s.phase !== 'result') s = lab.go(1 / 30);
        if (eye) { const { heading } = lab.car, p = of === 'target' && s.target, c = p ? { x: p.x, z: p.z, y: lab.ground(p.x, p.z) } : lab.car, sin = Math.sin(heading), cos = Math.cos(heading); lab.camera.position.set(c.x + cos * eye[0] + sin * eye[2], c.y + eye[1], c.z + sin * eye[0] - cos * eye[2]); lab.camera.lookAt(c.x, c.y + 0.8, c.z); lab.camera.updateMatrixWorld(); }
        const d = lab.render(); return { ...s, mph: Math.round(lab.car.speed * 2.237), ...d };
      }, { t, eye, of: arg('of') });
      console.log(String(t).padStart(6), JSON.stringify(s));
      await page.screenshot({ path: `${out}/${mission}-${String(t).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 90 });
      if (!has('ordinary')) continue;
      const high = await page.evaluate(() => { const was = lab.view(0); lab.render(); return was; });
      await page.screenshot({ path: `${out}/${mission}-${String(t).padStart(5, '0')}-ordinary.jpg`, type: 'jpeg', quality: 90 });
      await page.evaluate((high) => lab.view(high), high);
    }
    process.exitCode = 0;
  } else {
  await page.goto(`${base}/scripts/qa/waterfront/street-lab/index.html?events=${kind}${has('models') ? '&models=1' : ''}${has('high') ? '&quality=high' : ''}`);
  await page.waitForFunction('window.labReady', null, { timeout: 45000 });
  const began = await page.evaluate(({ street, seed, mph, lead, kind, aim }) => {
    lab.start({ street, seed, mph });
    if (aim) lab.aim = () => lab.events.info().live?.aim ?? null;
    lab.step(2);
    for (let i = 0; i < 60; i++) { if (lab.events.startNow(kind, lead)) return i; lab.step(1); }
    return -1;
  }, { street: arg('street', 'Folsom St'), seed: Number(arg('seed', 1)), mph: Number(arg('mph', 35)), lead: arg('lead') && Number(arg('lead')), kind, aim: arg('aim') });
  console.log(began < 0 ? 'it found no place to begin' : `began after ${began + 2} s`);
  const every = Number(arg('every', 1)), seconds = Number(arg('seconds', 14)), from = Number(arg('from', 0));
  for (let t = every; t <= seconds + 1e-6; t += every) {
    const s = await page.evaluate((e) => { lab.step(e); const i = lab.events.info(), d = lab.render(); return { mph: Math.round(lab.car.speed * 2.237), live: i.live, going: i.going, past: i.past.at(-1), pay: i.pay, sounds: i.sound.log.slice(-4).join(' '), ...d }; }, every);
    console.log(t.toFixed(2).padStart(6), JSON.stringify(s));
    if (t >= from) await page.screenshot({ path: `${out}/${kind}-${t.toFixed(2).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 });
  }
  }
} finally { await browser.close(); await server.close(); }
