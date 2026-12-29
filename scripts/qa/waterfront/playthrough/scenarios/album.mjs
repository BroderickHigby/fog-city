// The postcard album. A player collects a postcard by driving to its place, pressing P (photo mode),
// turning the camera until the guide says the sight is in frame, and pressing Space. Each new postcard
// pays $25. The album opens from the start menu (its small button) and in play (the pause menu).
//
// album-three   from the Ferry Building start: three postcards in three places along The Embarcadero
//               (the Ferry Building, under the Bay Bridge, Oracle Park), the album from the start menu,
//               from the pause menu and after a reload (the photos are kept), Esc on each, the notes.
// album-reach   no driving: for every postcard of the album and every sight of the start menu, the
//               nearest place a taxi or a walker can take its photo from (the game's own streets, ground
//               and rules.mjs). The table goes in the run's result.
import { StepFailed } from '../session.mjs';
import { loadRoads, streetGraph, planRoute, densify, ROOT } from './street-plan.mjs';

const PAGE = new URL('../daily.page.js', import.meta.url);
const a = (v) => v.extra?.album;
const dollars = (cents) => '$' + (cents / 100).toFixed(2);

let graphCache = null;
async function graph() {
  if (graphCache) return graphCache;
  const { isDispatchStreet } = await import(new URL('file://' + ROOT + '/waterfront/city-dispatch.mjs').href);
  graphCache = streetGraph(await loadRoads(), isDispatchStreet);
  return graphCache;
}

/** Drive along the streets to the street point nearest `to` { x, z } and stop there. */
async function driveTo(s, to, what) {
  const g = await graph(), v0 = s.last;
  const r = planRoute(g, { x: v0.car.x, z: v0.car.z, heading: v0.car.heading }, to) ?? planRoute(g, { x: v0.car.x, z: v0.car.z, heading: v0.car.heading }, to, { uTurn: true, sharpest: 3.1 });
  if (!r) throw new StepFailed(`No street route from ${Math.round(v0.car.x)}, ${Math.round(v0.car.z)} to ${Math.round(to.x)}, ${Math.round(to.z)}`);
  const pts = densify([[v0.car.x, v0.car.z], ...r.points]), end = pts.at(-1), prev = pts.at(-2);
  const stop = { x: end[0], z: end[1], heading: Math.atan2(end[0] - prev[0], -(end[1] - prev[1])) };
  const v = await s.drive(what, { kind: 'points', points: pts, stop }, (v) => Math.hypot(v.car.x - stop.x, v.car.z - stop.z) < 8 && Math.abs(v.car.speed) < .6, // (a careful driver stands 6 m short of the point)
    { sim: 60 + r.metres / 4, stall: 90, progress: (v) => -Math.hypot(v.car.x - stop.x, v.car.z - stop.z) });
  await s.goal({ kind: 'brake' });
  return { metres: r.metres, at: { x: Math.round(v.car.x), z: Math.round(v.car.z) } };
}

const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
/** In photo mode: turn the camera with the arrow keys, as a player does, until `target` [x, y, z] is in the middle. */
async function aim(s, target) {
  const kb = s.page.keyboard;
  for (let i = 0; i < 40; i++) {
    const x = a(await s.view()), c = x.cam;
    if (!c) throw new StepFailed('Photo mode closed while aiming');
    const dx = target[0] - c.eye[0], dy = target[1] - c.eye[1], dz = target[2] - c.eye[2];
    const yaw = Math.atan2(dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const ey = wrap(yaw - c.yaw), ep = pitch - c.pitch;
    // (a frame of the game turns the camera about 0.1 rad: near enough is when the guide turns gold, as a player sees it)
    if ((x.match && Math.abs(ey) < .25 && Math.abs(ep) < .25) || (Math.abs(ey) < .06 && Math.abs(ep) < .06)) return { turns: i, yaw: +c.yaw.toFixed(3), pitch: +c.pitch.toFixed(3), match: x.match, guide: x.guide };
    // (the look keys turn about 1.2 rad a second of game time at a 60 degree lens)
    const rate = 1.2 * c.fov / 60;
    const key = Math.abs(ey) >= Math.abs(ep) ? (ey > 0 ? 'ArrowRight' : 'ArrowLeft') : (ep > 0 ? 'ArrowUp' : 'ArrowDown');
    const seconds = Math.min(1.5, Math.max(.05, Math.max(Math.abs(ey), Math.abs(ep)) / rate * .8));
    await kb.down(key);
    const t0 = s.last.t;
    await s.until('the camera to turn', (v) => v.t >= t0 + seconds, { sim: 10, wall: 30, every: 60 }).catch(() => {});
    await kb.up(key);
  }
  throw new StepFailed('The camera did not turn to the sight in 40 tries');
}

/** P, aim at the postcard's subject, Space: the photo. Returns what the album says. */
async function photo(s, id) {
  const views = await s.eval(() => globalThis.__album.test.views());
  const view = views.find((v) => v.id === id);
  if (!view) throw new StepFailed(`No postcard "${id}" in this game`);
  await s.page.keyboard.press('p');
  await s.until('photo mode', (v) => a(v)?.photo, { sim: 5, wall: 30 });
  const aimed = await aim(s, view.target);
  const v1 = await s.until('the guide', (v) => a(v)?.guide, { sim: 3, wall: 20 }).catch(() => s.last);
  const before = a(v1).found.length, cents = v1.earnings.cents;
  await s.page.keyboard.press('Space');
  const v2 = await s.until('the photo', (v) => a(v)?.last && a(v).result, { sim: 10, wall: 60 });
  const res = a(v2);
  const got = res.last.newly.includes(id);
  // (the note after the photo goes by itself: 6 s for a postcard)
  const v3 = await s.until('the note to go', (v) => !a(v).result, { sim: 12, wall: 90 }).catch(() => null);
  await s.page.keyboard.press('p');
  const v4 = await s.until('photo mode to close', (v) => !a(v).photo, { sim: 5, wall: 30 });
  if (!got) throw new StepFailed(`The photo did not collect "${id}" (guide: "${a(v1).guide}", it collected ${JSON.stringify(res.last.ids)})`, { cam: a(v1).cam, aimed });
  if (a(v4).found.length !== before + res.last.newly.length) throw new StepFailed('The album count did not grow by the new postcards');
  if (v4.earnings.cents - cents !== res.last.cents) throw new StepFailed(`The meter grew ${dollars(v4.earnings.cents - cents)}; the note said ${dollars(res.last.cents)}`);
  if (!v3) throw new StepFailed('The note after the photo did not go away within 12 s');
  return { guide: a(v1).guide, newly: res.last.newly, cents: res.last.cents, note: res.result.text, noteBox: res.result.box, found: a(v4).found.length, total: a(v4).total };
}

export const scenarios = [
  {
    id: 'album-three',
    title: 'Postcard album: three postcards in three places, the album from the menus, a reload',
    query: { view: 'ferry' }, minutes: 45, page: PAGE,
    async run(s) {
      const open = await s.step('Open the game at the Ferry Building', async () => {
        const v = await s.boot({ view: 'ferry' });
        if (!a(v)) throw new StepFailed('The game has no album (globalThis.__album)');
        if (!a(v).introBtnShown) throw new StepFailed(`The start menu's album button is not shown ("${a(v).introBtn}")`);
        return { bootSeconds: s.bootSeconds, button: a(v).introBtn, total: a(v).total, storage: a(v).storage, blobs: a(v).blobs };
      });
      if (!open.ok) return;
      await s.step('Open the album from the start menu, and close it with Esc', async () => {
        await s.click('#album-intro');
        const v = await s.until('the album', (v) => a(v)?.open, { sim: 5, wall: 30 });
        const book = a(v).book;
        await s.page.keyboard.press('Escape');
        const v2 = await s.until('the album to close', (v) => !a(v).open, { sim: 5, wall: 30 }).catch(() => null);
        if (!v2) throw new StepFailed('Esc did not close the album');
        return { book, focus: a(v2).focus, introStill: v2.mode === 'intro' };
      });
      const drive = await s.step('Press "Free drive"', async () => {
        await s.click('#drive');
        const v = await s.until('the drive', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        await s.goal({ kind: 'brake' });
        await s.pass(2);
        return { at: { x: Math.round(v.car.x), z: Math.round(v.car.z) } };
      });
      if (!drive.ok) return;
      const shots = [
        { id: 'ferry-front', where: 'The Ferry Building from The Embarcadero', to: null },
        { id: 'bay-bridge-under', where: 'Under the Bay Bridge, The Embarcadero at Rincon Park', to: { x: 330, z: 470 } },
        { id: 'oracle-park', where: 'Oracle Park, King Street at Willie Mays Plaza', to: { x: 195, z: 1942 } },
      ];
      for (const shot of shots) {
        if (shot.to) {
          const went = await s.step(`Drive to ${shot.where}`, () => driveTo(s, shot.to, shot.where));
          if (!went.ok) continue;
        }
        await s.step(`Photo: ${shot.id}`, () => photo(s, shot.id));
      }
      await s.step('Open the album from the pause menu during play, and close it with Esc', async () => {
        await s.page.keyboard.press('Escape');
        await s.until('the pause menu', (v) => v.menuOpen, { sim: 5, wall: 30 });
        await s.click('#album-menu');
        const v = await s.until('the album', (v) => a(v)?.open, { sim: 5, wall: 30 });
        const book = a(v).book, found = a(v).found;
        // (the photos page: every postcard frame of the album that has a photo)
        await s.page.keyboard.press('Escape');
        const v2 = await s.until('the album to close', (v) => !a(v).open, { sim: 5, wall: 30 }).catch(() => null);
        if (!v2) throw new StepFailed('Esc did not close the album during play');
        const paused = v2.menuOpen;
        if (paused) await s.page.keyboard.press('Escape');
        if (found.length < 3) throw new StepFailed(`The album holds ${found.length} postcards after three photos`, { found });
        return { book, found, pauseMenuAfter: paused };
      });
      await s.step('Reload: the postcards and their photos are kept', async () => {
        const before = a(await s.view()).found;
        const v = await s.reload({ view: 'ferry' });
        const after = a(v).found;
        if (after.length !== before.length || before.some((id) => !after.includes(id))) throw new StepFailed(`After a reload the album has ${JSON.stringify(after)}; before ${JSON.stringify(before)}`);
        await s.click('#album-intro');
        const v2 = await s.until('the album', (v) => a(v)?.open, { sim: 5, wall: 30 });
        // (each page with a found postcard: the photo loads from IndexedDB)
        const pages = [];
        for (let i = 0; i < 8; i++) {
          // (a photo loads from IndexedDB after the page is drawn: give it 3 s on the page's clock)
          const w0 = s.last.clock.virtualMs;
          await s.until('the photos to load', (v) => a(v).book.imgs.every(Boolean) || v.clock.virtualMs > w0 + 3000, { wall: 30 });
          const b = a(await s.view());
          pages.push({ page: b.page, found: b.book.found, imgs: b.book.imgs });
          if (b.page === 'roll') break; // (the last page: the film roll, album/index.js info())
          await s.page.keyboard.press('ArrowRight');
          // (the start menu runs no simulation: up to 2 s on the page's own clock for the page to turn)
          const t0 = s.last.clock.virtualMs;
          const turned = await s.until('the next page', (v) => a(v).page !== b.page || v.clock.virtualMs > t0 + 2000, { wall: 30 });
          if (a(turned).page === b.page) throw new StepFailed(`ArrowRight did not turn the album page (on page ${b.page})`, { pages });
        }
        await s.page.keyboard.press('Escape');
        const missing = pages.filter((p) => p.imgs.some((x) => !x));
        if (missing.length) throw new StepFailed('A found postcard has no photo after the reload', { pages });
        return { button: a(v).introBtn, found: after, pages: pages.filter((p) => p.found) };
      });
    },
  },
  {
    id: 'album-reach',
    title: 'Postcard album and sights: where a taxi or a walker can take each one',
    query: { view: 'ferry' }, minutes: 20, page: PAGE,
    async run(s) {
      const g = await graph();
      const { WATERFRONT_VIEWS } = await import(new URL('file://' + ROOT + '/waterfront/sights/views.mjs').href);
      const postcards = (await import(new URL('file://' + ROOT + '/waterfront/menu-postcards/postcards.json').href, { with: { type: 'json' } })).default.views;
      const rules = await import(new URL('file://' + ROOT + '/waterfront/album/rules.mjs').href);
      const open = await s.step('Open the game', async () => { await s.boot({ view: 'ferry' }); return { bootSeconds: s.bootSeconds }; });
      if (!open.ok) return;
      // Street points every 4 m within 400 m of each place, with the game's ground under them.
      const edges = [...new Set(g.dirs.map((d) => d.edge))];
      const near = (x, z, r) => {
        const out = [];
        for (const e of edges) for (const p of densify(e.points, 4)) if (Math.hypot(p[0] - x, p[1] - z) <= r) out.push(p);
        return out;
      };
      const ground = async (pts) => (pts.length ? (await s.eval((p) => __waterfront.surfaceProbe(p).map((r) => r[0]), pts)) : []);
      const seaLevel = 0;
      /** The best a camera 14 m from an anchor (car roof 1.3 m, eyes 1.6 m) gets: the 3D gap to the eye spot and to the subject. */
      async function best(view, { reach, near: subj, air }) {
        const r = Math.max(reach, subj) + 60;
        const pts = near(view.eye[0], view.eye[2], r).concat(subj ? near(view.target[0], view.target[2], subj + 60) : []);
        const gy = await ground(pts);
        let car = Infinity;
        pts.forEach((p, k) => {
          const anchor = [p[0], gy[k] + 1.3, p[1]];
          const toEye = Math.max(0, Math.hypot(anchor[0] - view.eye[0], anchor[1] - view.eye[1], anchor[2] - view.eye[2]) - 14);
          const toSubj = subj ? Math.max(0, Math.hypot(anchor[0] - view.target[0], anchor[1] - view.target[1], anchor[2] - view.target[2]) - 14) : Infinity;
          car = Math.min(car, Math.min(toEye / reach, subj ? toSubj / subj : Infinity));
        });
        // On foot: a grid every 5 m round the eye spot (and the subject) on dry ground.
        const grid = [];
        for (const c of [view.eye, ...(subj ? [view.target] : [])]) for (let dx = -60; dx <= 60; dx += 5) for (let dz = -60; dz <= 60; dz += 5) grid.push([c[0] + dx, c[2] + dz]);
        const fy = await ground(grid);
        let foot = Infinity;
        grid.forEach((p, k) => {
          if (!(fy[k] > seaLevel + .3)) return; // (water)
          const anchor = [p[0], fy[k] + 1.6, p[1]];
          const toEye = Math.max(0, Math.hypot(anchor[0] - view.eye[0], anchor[1] - view.eye[1], anchor[2] - view.eye[2]) - 14);
          const toSubj = subj ? Math.max(0, Math.hypot(anchor[0] - view.target[0], anchor[1] - view.target[1], anchor[2] - view.target[2]) - 14) : Infinity;
          foot = Math.min(foot, Math.min(toEye / reach, subj ? toSubj / subj : Infinity));
        });
        return { car, foot }; // (unrounded: the game's reach test is inclusive and does not round)
      }
      await s.step('Every postcard: can a taxi or a walker reach its place?', async () => {
        const rows = [];
        for (const v of postcards) {
          if (!v.eye || !v.target) { rows.push({ id: v.id, note: 'no camera' }); continue; }
          const air = rules.AIR.includes(v.id);
          const b = await best(v, { reach: rules.reachRadius(v), near: rules.subjectRadius(v), air });
          rows.push({ id: v.id, name: v.name, place: v.place, weather: v.weather ?? 'clear', air, reach: Math.round(rules.reachRadius(v)), subject: Math.round(rules.subjectRadius(v)),
            car: +b.car.toFixed(3), foot: +b.foot.toFixed(3), taxi: !air && b.car <= 1, walk: !air && b.foot <= 1 });
        }
        const out = rows.filter((r) => !r.air && !r.taxi && !r.walk);
        // (a night, dusk or fog postcard needs that weather: the weather a player can choose)
        const weathers = await s.eval(() => [...document.querySelectorAll('#weather option')].map((o) => o.value));
        const noWeather = rows.filter((r) => r.weather !== 'clear' && !weathers.some((w) => (r.weather === 'dusk' ? ['dusk', 'blue-hour'] : [r.weather]).includes(w))).map((r) => r.id);
        return { weathers, noWeather, unreachable: out.map((r) => r.id), rows };
      });
      await s.step('Every sight of the start menu: how far is its camera from a street?', async () => {
        const rows = [];
        for (const [id, v] of Object.entries(WATERFRONT_VIEWS)) {
          if (!v.eye) { rows.push({ id, note: 'no camera' }); continue; }
          const pts = near(v.eye[0], v.eye[2], 300), gy = await ground(pts);
          let street = Infinity, high = null;
          pts.forEach((p, k) => { const d = Math.hypot(p[0] - v.eye[0], p[1] - v.eye[2]); if (d < street) { street = d; high = v.eye[1] - gy[k]; } });
          const [fy] = await ground([[v.eye[0], v.eye[2]]]);
          rows.push({ id, name: v.name, start: v.start ?? null, street: Number.isFinite(street) ? Math.round(street) : null, eyeAboveGround: +(v.eye[1] - fy).toFixed(1), eyeOverWater: !(fy > seaLevel + .3) });
        }
        return { rows };
      });
    },
  },
];
