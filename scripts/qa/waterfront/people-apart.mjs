#!/usr/bin/env node
// People apart, measured in the game (#815): at a few busy sidewalks, every tick of the game's fixed 60 Hz step
// for SECONDS, everyone within 35 m of the parked cab. Prints, per place:
//   jump      the largest move in one tick that is not walking: all of it for someone standing (under 0.12 m/s),
//             the part across their heading for a walker; and how many such moves are over 3 cm and over 7 cm
//   closest   the closest two people came, and how many pair-ticks were under 25 cm
//   inCars    person-ticks inside a car's outline, and how many cars were near (0 cars means it measured nothing)
// One tick is 1/60 s of game time whatever the frame rate, so these do not change with a slow frame; a frame
// that lets several ticks pass shows several ticks' moves at once.
//
//   node scripts/qa/waterfront/people-apart.mjs [base-url]      (default http://127.0.0.1:5173)
//   APART=0 turns the keeping apart off (the crowd's own moves, a control)
//   SECONDS=30 SPOTS='Name:x:z;Name:x:z' CHROME=chrome node scripts/qa/waterfront/people-apart.mjs http://127.0.0.1:5196
import { chromium } from '@playwright/test';

const base = (process.argv[2] ?? 'http://127.0.0.1:5173').replace(/\/$/, '');
const seconds = Number(process.env.SECONDS ?? 30);
const spots = (process.env.SPOTS ?? 'Jefferson at Taylor:-1290:-1360;Ferry Building:60:120;Wharf:-1080:-1300')
  .split(';').map((s) => { const [name, x, z] = s.split(':'); return { name, x: +x, z: +z }; });

const browser = await chromium.launch({ channel: process.env.CHROME ?? 'chrome', headless: process.env.HEADED !== '1' });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`${base}${process.env.PATH_PREFIX ?? "/waterfront/"}?view=wharf&weather=clear&perf=1&mute=1&analytics=off${process.env.APART === "0" ? "&apart=0" : ""}`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 240000 });
await page.locator('#drive').click();
await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 240000 });
await page.waitForFunction(() => window.__waterfront.info().cityLoad?.settled, null, { timeout: 240000, polling: 2000 });

for (const spot of spots) {
  const placed = await page.evaluate(({ x, z }) => { const W = window.__waterfront; for (const h of [0, 1.57, 3.14, -1.57]) if (W.placeCar(x, z, h, 0)) return true; return false; }, spot);
  await page.waitForTimeout(15000); // (the streets and people there stream in)
  // On foot beside the cab (F), as a player walking the sidewalk sees them; FOOT=0 stays in the cab.
  if (process.env.FOOT !== '0') { await page.evaluate(() => document.getElementById('walk')?.click()); await page.waitForTimeout(5000); }
  const onFoot = await page.evaluate(() => /Get in/.test(document.getElementById('walk')?.textContent ?? ''));
  const r = await page.evaluate((ticks) => {
    // (around the parked cab; given as numbers, so a build from before peopleApart() defaulted to the player reads too)
    const W = window.__waterfront, last = new Map(), c = W.info().car;
    let people = 0, jump = 0, jumpAt = null, over3 = 0, over7 = 0, closest = Infinity, under25 = 0, inCars = 0, cars = 0;
    for (let t = 0; t < ticks; t++) {
      W.advance(1);
      const a = W.peopleApart(c.x, c.z, 35, .25, true);
      people = Math.max(people, a.people); cars = Math.max(cars, a.cars); inCars += a.inside.length; under25 += a.pairs.length;
      for (const p of a.pairs) closest = Math.min(closest, p[2]);
      for (const [id, x, z, v, kind, h] of a.places) {
        const q = last.get(id);
        if (q) {
          const dx = x - q[0], dz = z - q[1];
          const still = v < .12 && q[2] < .12;
          const m = still ? Math.hypot(dx, dz) : Math.abs(dx * Math.cos(h) + dz * Math.sin(h)); // (across the heading: right is (cos, sin))
          if (Math.hypot(dx, dz) < 2) { if (m > jump) { jump = m; jumpAt = [+x.toFixed(1), +z.toFixed(1), kind, still ? 'standing' : 'walking']; } if (m > .03) over3++; if (m > .07) over7++; }
        }
        last.set(id, [x, z, v]);
      }
    }
    // (pairs under 25 cm are reported only by the gap given above, so closest is Infinity when there were none)
    return { people, jumpCm: +(jump * 100).toFixed(1), jumpAt, over3cm: over3, over7cm: over7, closestUnder25: closest === Infinity ? null : +(closest * 100).toFixed(0), pairTicksUnder25cm: under25, inCars, carsNear: cars };
  }, Math.round(seconds * 60));
  console.log(JSON.stringify({ place: spot.name, placed, onFoot, seconds, ...r }));
  if (process.env.FOOT !== '0') { await page.evaluate(() => document.getElementById('walk')?.click()); await page.waitForTimeout(4000); } // (back in the cab before the next place)
}
console.log(JSON.stringify({ errors: errors.length, firstError: errors[0] ?? null }));
await browser.close();
