/** The T. rex: stand until it throws the car, then drive off along JFK Drive with it at the side. */
export default async function play({ page, tick, state, shot, log }) {
  for (let i = 0; i < 400; i++) { await tick(0.1); const s = await state(); if (s.wild?.live?.trex?.mode) { log('there', JSON.stringify(s)); break; } if (i % 40 === 39) log(JSON.stringify(s)); }
  let last = '', n = 0;
  const watch = async (name) => { const s = await state(), t = s.wild.live.trex; if (t.mode !== last || s.note !== watch.note) { last = t.mode; watch.note = s.note; log(t.mode, JSON.stringify(t), JSON.stringify(s.car), s.note ?? ''); await shot(String(n++).padStart(2, '0') + '-' + name + '-' + t.mode); } return t; };
  await watch('first');
  for (let i = 0; i < 260; i++) { const t = await watch('stand'); await tick(1 / 15); if (t.mode === 'gloat') break; }
  for (let i = 0; i < 12; i++) { await tick(1 / 15); if (i % 4 === 0) await shot('thrown-' + i); }
  // (the road as the game's own route has it is not needed: the drive is short and straight west)
  await page.evaluate(() => window.__waterfront.placeCar(-9040, 2914, -Math.PI / 2 - 0.32, 12));
  await page.keyboard.down('w');
  for (let i = 0; i < 260; i++) { const t = await watch('drive'); await tick(1 / 15); if (i % 14 === 0) await shot('drive-' + String(i).padStart(3, '0')); if (t.mode === 'home') break; }
  await page.keyboard.up('w');
  log(JSON.stringify(await page.evaluate(() => window.__fogLoops.info().perf.wild)));
}
