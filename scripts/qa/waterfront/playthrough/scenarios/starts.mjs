// Every start of the start menu's "Starting area" list, chosen through the list as a player does (the
// arrows to the list, the right arrow to turn it, Enter on "Free drive": the page loads again with
// view= and enter=). Each start must put the taxi on a street, on its wheels, out of buildings, parked
// cars and water, with a street name in the HUD and a first fare that E can book. Also flight: "Fly
// around" (behind More, with ?fly=1), a minute in the air, back, and on in the taxi.
import { StepFailed } from '../session.mjs';
import { tapKey } from './bindings.mjs';

const PAGE = new URL('../keys.page.js', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** After the page loaded again: the bot's skill, its pad and the warp, as boot() sets them. */
export async function rearm(s, { wall = 300 } = {}) {
  const t0 = Date.now();
  for (;;) {
    const ok = await s.page.evaluate(() => Boolean(window.__waterfront && window.__pt)).catch(() => false);
    if (ok) break;
    if (Date.now() - t0 > wall * 1000) throw new StepFailed(`The game did not load again within ${wall} s`);
    await sleep(500);
  }
  await s.page.evaluate(([skill, seed]) => { window.__pt.setSkill(skill, seed); window.__pt.padOn(true); }, [s.o.skill, s.o.seed]);
  await s.warp(true);
}

/** The start menu again (a reload of the page without a start, as a player who wants another start does). */
async function backToMenu(s, base) {
  await s.page.goto(base, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const t0 = Date.now();
  for (;;) {
    const ready = await s.page.evaluate(() => { const d = document.getElementById('drive'); return Boolean(window.__waterfront && d && !d.disabled); }).catch(() => false);
    if (ready) break;
    if (Date.now() - t0 > 300000) throw new StepFailed('The start menu did not come back within 300 s');
    await sleep(500);
  }
  await rearm(s);
}

/** Put the focus on `id` with the down arrow (at most 30 presses). */
async function arrowTo(s, id) {
  // (down first; where the down arrow no longer moves the focus, at the end of the list, up: as a player does.
  // "Back to start" leaves the focus on "Fly around", below "Free drive".)
  let key = 'ArrowDown', last = null, same = 0;
  const trail = [];
  for (let n = 0; n < 40; n++) {
    const at = await s.eval(() => document.activeElement?.id || document.activeElement?.tagName || null);
    if (at === id) return n;
    trail.push(at);
    same = at === last ? same + 1 : 0;
    last = at;
    if (same >= 2 && key === 'ArrowDown') { key = 'ArrowUp'; same = 0; }
    await tapKey(s, key); await sleep(150);
  }
  throw new StepFailed(`The arrows did not bring the focus to #${id}`, { trail });
}

/** What a start must be: the facts about the taxi and the street where it stands. */
const place = (s) => s.eval(() => {
  const w = window.__waterfront, i = w.info(), c = i.car;
  const near = w.vehiclesNear(c.x, c.z, 8);
  const cars = [...near.parked, ...near.kerb, ...near.traffic].map((v) => ({ kind: near.parked.includes(v) ? 'parked' : near.kerb.includes(v) ? 'kerb' : 'traffic', d: +Math.hypot(v.x - c.x, v.z - c.z).toFixed(1), r: v.halfWidth }));
  const road = i.routeMetres != null ? w.routeAt(i.routeMetres) : null;
  return {
    mode: i.mode, x: +c.x.toFixed(1), z: +c.z.toFixed(1), y: +c.y.toFixed(2), grounded: c.grounded, tumble: Boolean(i.suspension?.tumble), water: i.waterCrash?.phase ?? null,
    street: document.getElementById('street')?.textContent?.trim() ?? '', place: document.getElementById('place')?.textContent?.trim() ?? '',
    cross: +(i.crossTrack ?? 0).toFixed(2), width: road?.width ?? null, roadName: road?.name ?? null, nearest: cars.sort((a, b) => a.d - b.d)[0] ?? null, onFoot: Boolean(i.onFoot),
  };
});

// The list has 59 entries (8 on the waterfront, 51 neighborhoods), and each entry loads the game twice. One
// scenario for the whole list had a limit of 120 minutes, the same as the limit of the workflow's job: a slow
// machine would lose its report. The list is played in STARTS_PARTS parts, each a scenario with its own limit.
// That one scenario also pressed the right arrow only, 40 times at most: it could not reach the entries above
// the one the list opens on (Marina Green, the fourth), nor the last of a list this long.
export const STARTS_PARTS = 6;
export const STARTS_PART_MINUTES = 60;

/** The entries of `list` that part `k` (from 0) of `parts` plays: each entry is in one part, in the list's order. */
export const partOfList = (list, k, parts = STARTS_PARTS) => list.filter((_, i) => Math.floor(i * parts / list.length) === k);

/** The key that turns the list from entry `shown` toward entry `want`. */
export const arrowToward = (shown, want) => (shown < want ? 'ArrowRight' : 'ArrowLeft');

const startsPart = (k) => ({
  id: `starts-${k + 1}-of-${STARTS_PARTS}`,
  title: `Part ${k + 1} of ${STARTS_PARTS} of the "Starting area" list, chosen by keys: the taxi on a street, a first fare booked with E`,
  query: {},
  page: PAGE,
  minutes: STARTS_PART_MINUTES,
  async run(s) {
    const open = await s.step('Open the game and read the "Starting area" list', async () => {
      await s.boot({});
      const list = await s.eval(() => [...document.getElementById('intro-location').options].map((o) => ({ value: o.value, label: o.textContent })));
      return { entries: list.length, part: partOfList(list, k).map((o) => o.label), list };
    });
    if (!open.ok) return;
    const base = s.address, all = open.result.list;
    for (const { value, label } of partOfList(all, k)) {
      await s.step(`Start: ${label}`, async () => {
        if (s.last?.mode !== 'intro') await backToMenu(s, base);
        await arrowTo(s, 'intro-location');
        // (the list opens on the game's own start, which is not its first entry: the right arrow goes down the
        // list and the left arrow goes up it, one entry for each press, and neither goes round the end)
        const want = all.findIndex((o) => o.value === value);
        const shown = () => s.eval(() => document.getElementById('intro-location').selectedIndex);
        let turns = 0;
        for (let i = await shown(); i !== want && turns < all.length + 2; i = await shown()) { await tapKey(s, arrowToward(i, want)); turns++; await sleep(80); }
        if (await s.eval(() => document.getElementById('intro-location').value) !== value) throw new StepFailed(`The left and right arrows did not reach "${label}"`);
        const url0 = s.page.url();
        await arrowTo(s, 'drive');
        await tapKey(s, 'Enter');
        // (a start other than the page's own loads the page again: a new page, the bot set up again)
        await sleep(2500);
        if (s.page.url() !== url0) await rearm(s);
        const v = await s.until('the drive at the new start', (v) => v.ready && v.mode === 'driver', { sim: 60, wall: 300 });
        const url = new URL(s.page.url());
        await s.goal({ kind: 'idle' });
        await s.pass(3);
        const p = await place(s);
        const bad = [];
        if (!p.grounded || p.tumble) bad.push('the taxi is not on its wheels');
        if (p.water && p.water !== 'driving') bad.push(`the taxi is in the water (${p.water})`);
        if (!p.street) bad.push('the HUD shows no street name');
        if (p.width && Math.abs(p.cross) > p.width / 2 + 1) bad.push(`the taxi is ${p.cross} m from the middle of a ${p.width} m street`);
        if (p.nearest && p.nearest.kind !== 'traffic' && p.nearest.d < p.nearest.r + 1) bad.push(`a ${p.nearest.kind} car is ${p.nearest.d} m from the taxi`);
        // (the taxi drives off: not shut in by a building or a car)
        // (30 m, or less where the start's block ends sooner: before a fare the robot's line is that block, and it stops for its end.
        // Folsom Street starts 36 m before a crossing)
        const from = { x: p.x, z: p.z }, line = s.last.route, far = Math.round(Math.max(12, Math.min(30, line.length - line.s - 16)));
        await s.drive(`${far} m of driving`, { kind: 'route' }, (v) => Math.hypot(v.car.x - from.x, v.car.z - from.z) > far, { sim: 45, progress: (v) => Math.hypot(v.car.x - from.x, v.car.z - from.z) * 10, stall: 25 })
          .catch((e) => bad.push(`the taxi could not drive ${far} m: ` + e.message));
        await s.goal({ kind: 'brake' });
        await s.until('the taxi to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 }).catch(() => {});
        await s.goal({ kind: 'idle' });
        await tapKey(s, 'e');
        const fare = await s.until('a booking after E', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 30 }).catch(() => null);
        if (!fare) bad.push('E booked no fare in 30 s');
        const result = { view: url.searchParams.get('view'), at: { x: p.x, z: p.z }, street: p.street, place: p.place, cross: p.cross, width: p.width, nearest: p.nearest, booked: fare ? { pickup: fare.fare.booking.pickup, drop: fare.fare.booking.drop, toPickup: Math.round(fare.fare.target.s - fare.route.s) } : null, boardT: +v.t.toFixed(1) };
        if (bad.length) throw new StepFailed(`${label}: ${bad.join('; ')}`, result);
        return result;
      });
      // (back to a fresh menu for the next start)
      try { await backToMenu(s, base); } catch (e) { await s.step('The start menu comes back', async () => { throw e; }); return; }
    }
  },
});
export const startsParts = Array.from({ length: STARTS_PARTS }, (_, k) => startsPart(k));

/** The camera's place, the mode and the HUDs: what flight changes. */
const sky = (s) => s.eval(() => {
  const i = window.__waterfront.info();
  return { mode: i.mode, camera: i.camera.map((n) => +n.toFixed(1)), car: { x: +i.car.x.toFixed(1), z: +i.car.z.toFixed(1), speed: +i.car.speed.toFixed(2) }, onFoot: Boolean(i.onFoot),
    hud: !document.getElementById('hud').hidden, intro: !document.getElementById('intro').hidden, panel: !document.getElementById('flight-return')?.closest('[hidden]'),
    returnLabel: document.getElementById('flight-return')?.textContent ?? null, focus: document.activeElement?.id || document.activeElement?.tagName };
});
const dist = (a, b) => Math.hypot(a.camera[0] - b.camera[0], a.camera[2] - b.camera[2]);

/** Let `seconds` of frame time pass (in flight and in the start menu the sim and its clock stand still; the frames run). */
async function frames(s, seconds) {
  const t0 = (await s.eval(() => window.__pt.clock().simSeconds));
  const end = Date.now() + Math.max(60, seconds * 6) * 1000;
  while ((await s.eval(() => window.__pt.clock().simSeconds)) < t0 + seconds) {
    if (Date.now() > end) throw new StepFailed(`${seconds} s of frames did not pass`);
    await sleep(200);
  }
}

async function fly(s, seconds) {
  // (W forward, then Shift for speed, E up, Q down, A and D to the side: the flight keys)
  const a = await sky(s);
  const plan = [['w', seconds * .4], ['w+Shift', seconds * .25], ['e', seconds * .1], ['d', seconds * .1], ['q', seconds * .05], ['s', seconds * .1]];
  for (const [keys, t] of plan) {
    const list = keys.split('+');
    for (const k of list) await s.page.keyboard.down(k);
    try { await frames(s, t); } finally { for (const k of list.reverse()) await s.page.keyboard.up(k); }
  }
  const b = await sky(s);
  return { metres: +dist(a, b).toFixed(0), climb: +(b.camera[1] - a.camera[1]).toFixed(1), from: a.camera, to: b.camera };
}

export const flight = {
  id: 'flight-start-menu',
  title: 'Flight (?qa=1 shows "Fly around"): "Fly around" behind More, a minute in the air, back to the start menu, the drive, the menu\'s fly button, back to the taxi, drive on',
  // (?fly=1 opens the game in flight, with no start menu; ?qa=1 shows "Fly around" in the start menu: flight-access.mjs)
  query: { qa: '1' },
  page: PAGE,
  minutes: 25,
  async run(s) {
    const open = await s.step('Open the game with ?qa=1', async () => { await s.boot(flight.query); return { focus: (await sky(s)).focus }; });
    if (!open.ok) return;
    const up = await s.step('More, then "Fly around", by keys', async () => {
      const moreId = await s.eval(() => { const b = document.querySelector('.mc-more-btn'); b.id ||= 'mc-more-btn'; return b.id; });
      // (with ?fly=1 the start menu gives its first focus to "Fly around", which sits in the closed More view: the
      // focus stays on the page and the arrows do nothing. A player then clicks into the menu or presses Tab.)
      const first = await s.eval(() => document.activeElement?.id || document.activeElement?.tagName);
      if (!await s.eval(() => document.getElementById('intro').contains(document.activeElement))) await tapKey(s, 'Tab');
      await arrowTo(s, moreId); await tapKey(s, 'Enter'); await sleep(400);
      await arrowTo(s, 'fly-start'); await tapKey(s, 'Enter');
      const v = await s.until('flight', (v) => v.mode === 'flight', { sim: 20, wall: 120 });
      const a = await sky(s);
      if (a.hud || a.intro) throw new StepFailed(`In flight the driving HUD is ${a.hud ? 'shown' : 'hidden'} and the start menu ${a.intro ? 'shown' : 'hidden'}`, { a });
      return { t: v.t, label: a.returnLabel, firstFocus: first };
    });
    if (!up.ok) return;
    await s.step('Fly for a minute', async () => {
      const f = await fly(s, 60);
      if (f.metres < 300) throw new StepFailed(`A minute of flight keys moved the camera ${f.metres} m`, f);
      return f;
    });
    await s.step('"Back to start" returns to the start menu', async () => {
      await s.eval(() => document.getElementById('flight-return').focus());
      await tapKey(s, 'Enter');
      await frames(s, 1);
      const a = await sky(s);
      if (a.mode !== 'intro' || !a.intro) throw new StepFailed(`After "Back to start" the mode is "${a.mode}", the start menu ${a.intro ? 'shown' : 'hidden'}`, { a });
      return { mode: a.mode, focus: a.focus };
    });
    const drive = await s.step('Free drive', async () => {
      // ("Back to start" comes back to the start menu's "More" panel, on "Fly around": Esc goes back to the
      // first panel, as its "‹ Back" does, menu-clean showMore)
      if (await s.eval(() => document.activeElement?.id) === 'fly-start') { await tapKey(s, 'Escape'); await sleep(300); }
      await arrowTo(s, 'drive'); await tapKey(s, 'Enter');
      await s.until('the drive', (v) => v.mode === 'driver', { sim: 20, wall: 120 });
      await s.drive('100 m of driving', { kind: 'route' }, (v) => v.route.s > 100, { sim: 60, progress: (v) => v.route.s, stall: 30 });
      await s.goal({ kind: 'brake' }); await s.until('the taxi to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 }); await s.goal({ kind: 'idle' });
      return (await sky(s)).car;
    });
    if (!drive.ok) return;
    await s.step('The menu\'s "Fly around San Francisco", Esc back to the taxi', async () => {
      const a = await sky(s);
      await tapKey(s, 'Escape');
      // ("Fly around San Francisco" sits in the menu's "More" fold: open it, as a player does)
      await s.eval(() => document.querySelector('#options details.mc-pause-more summary')?.focus());
      if (await s.eval(() => Boolean(document.querySelector('#options details.mc-pause-more:not([open])')))) await tapKey(s, 'Enter');
      for (let n = 0; n < 30 && await s.eval(() => document.activeElement?.id) !== 'fly-drive'; n++) { await tapKey(s, 'ArrowDown'); await s.pass(.2); }
      if (await s.eval(() => document.activeElement?.id) !== 'fly-drive') throw new StepFailed('The down arrow did not reach "Fly around San Francisco"');
      await tapKey(s, 'Enter');
      await s.until('flight', (v) => v.mode === 'flight', { sim: 10, wall: 60 });
      const f = await fly(s, 20);
      const label = (await sky(s)).returnLabel;
      await tapKey(s, 'Escape');
      await frames(s, 1);
      const b = await sky(s);
      if (b.mode !== 'driver' || !b.hud) throw new StepFailed(`After Esc in flight the mode is "${b.mode}", the HUD ${b.hud ? 'shown' : 'hidden'}`, { b });
      if (Math.hypot(b.car.x - a.car.x, b.car.z - a.car.z) > 2) throw new StepFailed('The taxi moved while the player flew', { a, b });
      return { flown: f.metres, label, back: b.mode };
    });
    await s.step('Drive on after flight', async () => {
      const from = (await s.view()).route.s;
      await s.drive('150 m of driving', { kind: 'route' }, (v) => v.route.s > from + 150, { sim: 60, progress: (v) => v.route.s, stall: 30 });
      await s.goal({ kind: 'idle' });
      return { ok: true };
    });
  },
};

export const scenarios = [...startsParts, flight];
