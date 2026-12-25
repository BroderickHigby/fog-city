/**
 * No surprise starts in a race (task board): start a race with its button, put the car beside each one, and
 * look at what it does for 6 game seconds:   node scripts/qa/waterfront/wild-lab/game.mjs OUT in-race low
 */
const AT = { trex: [-9060, 2921], serpent: [-10252, 3600], ufo: [-4713, 4601], runaway: [-1340, 380], bigfoot: [-7336, -146], whale: [-6960, -1489], plane: [-6498, -906] };
const CALM = { trex: ['graze', 'home'], serpent: ['swim', 'dive'], ufo: ['drift', 'away', 'leave'], runaway: ['wait'], bigfoot: ['away', 'vanish'], whale: ['swim', 'leap'], plane: ['circle', 'loop', 'climb'] };
export default async function inRace({ page, tick, log }) {
  const race = () => page.evaluate(() => { const r = window.__waterfront.info().race; return { phase: r?.phase ?? r?.state ?? null, locked: r?.locked ?? null }; });
  for (let i = 0; i < 20; i++) await tick(0.1);
  const said = await page.evaluate(() => {
    const start = document.getElementById('race-start');
    if (!start || start.hidden || start.disabled) return 'no Start race button';
    start.click(); const b = [...document.querySelectorAll('#race-courses button')].find((x) => /Ferry|Wharf/.test(x.textContent)); b?.click(); return b?.textContent ?? 'no course';
  });
  log('start', said);
  for (let i = 0; i < 90 && !(await race()).locked; i++) await tick(0.2);
  log('race', JSON.stringify(await race()));
  if (!(await race()).locked) return log('in a race: NOT TESTED, no race began');
  let bad = 0;
  for (const [id, [x, z]] of Object.entries(AT)) {
    await page.evaluate(([a, b]) => window.__waterfront.placeCar(a, b, 0, 8), [x, z]);
    const modes = new Set();
    for (let i = 0; i < 60; i++) { await tick(0.1); const m = await page.evaluate((k) => window.__fogLoops.module('wild').info().live[k]?.mode ?? null, id); if (m) modes.add(m); }
    if (!(await race()).locked) { log('the race is over: the rest is not tested'); bad++; break; }
    const on = [...modes].filter((m) => !CALM[id].includes(m)); bad += on.length;
    log(id, on.length ? 'FAIL' : modes.size ? 'pass' : 'pass (not even loaded)', [...modes].join(), JSON.stringify(await race()));
  }
  log(bad ? 'in a race: FAIL' : 'in a race: pass');
}
inRace.stay = true;
