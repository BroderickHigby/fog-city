// Two players in one room (GitHub issue 520), with the game's own room server on this machine: nothing here reaches the hosted one.
// A scripted driver, whose speed is known, shows whether another player's car jumps on a line as uneven as one at home. Then a second
// real page of the game comes in: each sees the other's car with the name above it, and sees it drive. Then the first player's line
// goes quiet, and later breaks: the game drives on, and the two meet again when the line is back.
// Two drivers who stand next to each other are put into a race by themselves (waterfront/multiplayer/near-race.mjs): `online-race` looks at
// the player's own screen in it, and leaves it the way a player would.
import net from 'node:net';
import { Session, StepFailed } from '../session.mjs';
import { startServer } from '../../../../../server/multiplayer/main.mjs';
import { startBot } from '../../../../../server/multiplayer/bot.mjs';
import { tapKey } from './bindings.mjs';

const ROOM = 'TWOPL', FEET = 3.28084, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** What a player may see of another one's car: seconds until it is there, and feet that it jumps. */
export const LIMITS = Object.freeze({ seen: 5, jumpFeet: 3 });
/** Seconds of one picture from which on the machine stood still (a picture of this small window takes about 0.04). */
const STOOD = .12;

/**
 * The line of a player at home to the server at `target`: every piece of data comes `delay` to `delay + jitter` ms later, in order.
 * quiet() holds everything back (a dead spot), cut() breaks it (the router is off), mend() is the line as before.
 */
export async function homeLine(target, { delay = 40, jitter = 30, rng = Math.random } = {}) {
  const { hostname, port } = new URL(target), sockets = new Set();
  let down = false, held = null, free = null;
  const carry = (from, to) => {
    let tail = Promise.resolve();
    from.on('data', (piece) => {
      const at = performance.now() + delay + rng() * jitter;
      tail = tail.then(async () => { await held; const left = at - performance.now(); if (left > 0) await sleep(left); if (!to.destroyed) to.write(piece); });
    });
    from.on('error', () => {});
    from.on('close', () => { sockets.delete(from); tail.then(() => to.destroy()); });
  };
  const server = net.createServer({ noDelay: true }, (near) => {
    if (down) { near.destroy(); return; }
    const far = net.connect({ port: Number(port), host: hostname, noDelay: true });
    for (const s of [near, far]) sockets.add(s);
    carry(near, far); carry(far, near);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const mend = () => { down = false; free?.(); held = free = null; };
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    quiet() { held ??= new Promise((r) => { free = r; }); },
    cut() { mend(); down = true; for (const s of sockets) s.destroy(); },
    mend,
    async close() { this.cut(); await new Promise((r) => server.close(r)); },
  };
}

/**
 * The worst step of a car that drives `speed` m/s, in feet away from what that speed gives: [[ms, x, z], ...] as the page drew it.
 * `tookSeconds`: how long the picture with that step took.
 */
export function worstJump(seen, speed) {
  let worst = 0, took = 0, pictures = 0, longest = 0;
  for (let n = 1; n < seen.length; n++) {
    const [t0, x0, z0] = seen[n - 1], [t, x, z] = seen[n], dt = (t - t0) / 1000;
    const off = Math.abs(Math.hypot(x - x0, z - z0) - speed * dt) * FEET;
    if (off > worst) { worst = off; took = dt; }
    longest = Math.max(longest, dt); pictures++;
  }
  return { feet: +worst.toFixed(2), tookSeconds: +took.toFixed(2), pictures, longestPicture: +longest.toFixed(2) };
}

const room = (s) => s.eval(() => { const i = globalThis.__fogMultiplayer?.info(); return i ? { link: i.link, code: i.room?.code ?? null, me: i.account?.name ?? null, players: (i.room?.players ?? []).map((p) => p.name), note: i.ui.note } : null; });
/** Look until `done(await read())`, for at most `seconds` of real time: { value, seconds }, or null. */
async function within(read, done, seconds) {
  const t0 = Date.now();
  for (;;) {
    const value = await read();
    if (done(value)) return { value, seconds: +((Date.now() - t0) / 1000).toFixed(1) };
    if (Date.now() - t0 > seconds * 1000) return null;
    await sleep(100);
  }
}
const sees = (s, name) => s.eval((who) => window.__pt.other.now(who), name), whole = (c) => Boolean(c?.loaded && c.shown && c.tag);
/** The player's own car and clock. */
const own = (s) => s.eval(() => { const i = window.__waterfront.info(); return { x: i.car.x, z: i.car.z, heading: i.car.heading, speed: i.car.speed, tick: i.simTick, at: performance.now(), menuOpen: !document.getElementById('options').hidden }; });
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The player's place in the room's race ({ started, ready, dist, … }), or null. */
const mine = (s) => s.eval(() => globalThis.__fogMultiplayer?.info().race?.mine ?? null);
/** The pause menu's button for a ride or a race: opened with Esc, read, and pressed (`press`). { says, left }: what it said, and whether the car is out of the race and the menu shut. */
async function menuButton(s, press, picture = null) {
  if (!(await s.view()).menuOpen) await tapKey(s, 'Escape');
  if (!await within(() => s.view(), (v) => v.menuOpen, 20)) throw new StepFailed('The pause menu did not open');
  const says = await within(() => s.eval(() => document.getElementById('fare').textContent.trim()), Boolean, 5);
  if (picture) await s.picture(picture);
  if (!press) { await tapKey(s, 'Escape'); await within(() => s.view(), (v) => !v.menuOpen, 20); return { says: says?.value ?? '', left: false }; }
  await s.click('#fare', { must: false });
  const left = await within(async () => ({ on: await s.eval(() => globalThis.__fogMultiplayer.racing()), menu: (await s.view()).menuOpen }), (r) => !r.on && !r.menu, 10);
  if ((await s.view()).menuOpen) { await tapKey(s, 'Escape'); await within(() => s.view(), (v) => !v.menuOpen, 20); }
  return { says: says?.value ?? '', left: Boolean(left) };
}
/** What the player's own screen gets wrong while a race with others of the room has the car, or null. */
export function raceFaults({ loops, door, hail, offer, out, words, says, left }) {
  const wrong = [];
  if (!loops) wrong.push('the loops do not know the race');
  if (door) wrong.push(`the row of controls names "${door}"`);
  if (hail) wrong.push('the small map has a button for a rider');
  if (offer) wrong.push(`the challenge "${offer}" is offered`);
  if (says !== 'Leave race') wrong.push(`the pause menu's button says "${says}"`);
  if (out) wrong.push('the door let the player out of a car in a race');
  else if (!/leave the race/i.test(words)) wrong.push(`the door key only says "${words}"`);
  if (says === 'Leave race' && !left) wrong.push('"Leave race" did not leave it');
  return wrong.join(' · ') || null;
}

const nearRace = {
  id: 'online-race',
  title: 'Two drivers who meet are in a race: the screen knows it, and the pause menu and the key E leave it',
  viewport: { width: 1280, height: 720 }, page: [new URL('../pad.page.js', import.meta.url)], task: '#488', minutes: 25,
  async run(s) {
    const server = await startServer({ port: 0 }), name = 'Near-Driver', room = 'NEARR';
    let driver = null;
    /** The other driver stops `metres` to the right of the player's car and goes round there in a small circle. */
    const beside = async (metres) => { const me = await own(s); return { x: me.x + metres * Math.cos(me.heading), z: me.z + metres * Math.sin(me.heading) }; };
    const begun = (seconds) => within(() => mine(s), (m) => Boolean(m?.started), seconds);
    try {
      const alone = await s.step('The player drives, alone in a room', async () => {
        await s.boot({ view: 'marina', mp: '1', mpUrl: server.url, room, events: 'off' });
        await s.click('#drive');
        await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        await s.goal({ kind: 'idle' });
        await s.warp(false); // (the room server lives by the real clock)
        if (!await within(() => s.eval(() => globalThis.__fogMultiplayer?.info().link), (l) => l === 'open', 60)) throw new StepFailed('Not in the room a minute after the drive began');
      });
      if (!alone.ok) return;
      const met = await s.step('Another driver stops beside the car: the two are in a race, and nobody pressed a key', async () => {
        const at = await beside(16), y = await s.eval(([x, z]) => window.__waterfront.surfaceProbe([[x, z]])[0][0], [at.x, at.z]);
        driver = await startBot({ base: server.url, room, ...at, y, radius: 5, speed: 1.5, name, finishAfterMs: 600_000 });
        const on = await begun(120);
        if (!on) throw new StepFailed('No race began', await s.eval(() => { const i = globalThis.__fogMultiplayer.info(); return { race: i.race, near: i.near, note: i.ui.note }; }));
        return { seconds: on.seconds, course: await s.eval(() => globalThis.__fogMultiplayer.info().race.course) };
      });
      if (!met.ok) return;
      await s.step('In the race: no rider, no challenge and no door, and the pause menu leaves it', async () => {
        await sleep(1500);
        const seen = await s.eval(() => {
          const see = (id) => { const n = document.getElementById(id); return n && !n.hidden && n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? n.textContent.replace(/\s+/g, ' ').trim() : ''; };
          return { loops: globalThis.__fogLoops?.state?.()?.racing ?? null, door: (window.__waterfront.info().controlBar?.chips ?? []).find((c) => /Get out/.test(c)) ?? '', hail: see('hail'), offer: see('pg-offer') };
        });
        await s.picture('in-the-race');
        const { says } = await menuButton(s, false, 'menu-in-the-race');
        await tapKey(s, 'f');
        await sleep(700);
        const door = await s.eval(() => { const n = document.getElementById('notice'); return { out: Boolean(window.__waterfront.info().onFoot), words: n.hidden ? '' : n.textContent.trim() }; });
        await s.picture('door-key-in-the-race');
        const button = door.out ? { left: false } : await menuButton(s, true), read = { ...seen, ...door, says, left: button.left }, wrong = raceFaults(read);
        if (wrong) throw new StepFailed(wrong, read);
        await sleep(6000);
        if (await s.eval(() => globalThis.__fogMultiplayer.racing())) throw new StepFailed('Six seconds after the player left, the next race had the car');
        return read;
      });
      await s.step('They part and meet again: the next race, and the key E, held, leaves it', async () => {
        // (for the case that the step before did not get out: nobody on foot, and no race)
        await s.eval(() => { const mp = globalThis.__fogMultiplayer; if (mp.racing()) mp.quitRace(); });
        if (await s.eval(() => Boolean(window.__waterfront.info().onFoot))) { await tapKey(s, 'f'); await sleep(4000); }
        driver.send({ t: 'race', a: 'quit' });
        const far = await beside(400);
        driver.place(far.x, far.z);
        if (!await within(() => s.eval(() => globalThis.__fogMultiplayer.info()), (i) => i.race.phase === 'idle' && !i.near.resting.length, 60)) throw new StepFailed('The two did not part', await s.eval(() => { const i = globalThis.__fogMultiplayer.info(); return { race: i.race, near: i.near }; }));
        const near = await beside(16);
        driver.place(near.x, near.z);
        const on = await begun(120);
        if (!on) throw new StepFailed('No second race began', await s.eval(() => { const i = globalThis.__fogMultiplayer.info(); return { race: i.race, near: i.near, note: i.ui.note }; }));
        await s.page.keyboard.down('e');
        let left;
        try { left = await within(() => s.eval(() => globalThis.__fogMultiplayer.racing()), (r) => !r, 6); } finally { await s.page.keyboard.up('e'); }
        await s.picture('key-e');
        if (!left) throw new StepFailed('The key E, held for six seconds, did not leave the race');
        return { heldFor: left.seconds };
      });
    } finally {
      driver?.close();
      await server.close();
    }
  },
};

const two = {
  id: 'online-two',
  title: 'Two players in one room: each sees the other drive, with the name above the car, and a lost connection stops nobody',
  viewport: { width: 800, height: 450 }, page: ['pad', 'online'].map((name) => new URL(`../${name}.page.js`, import.meta.url)), task: '#520', minutes: 20,
  async run(s) {
    const server = await startServer({ port: 0 }), line = await homeLine(server.url);
    const second = new Session(s.browser, { ...s.o, name: s.o.name + '-second' });
    const drive = async (p, at) => {
      await p.boot({ view: 'marina', mp: '1', mpUrl: at, room: ROOM });
      await p.click('#drive');
      await p.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await p.goal({ kind: 'idle' });
      // (the room server lives by the real clock)
      await p.warp(false);
      return within(() => room(p), (r) => r?.link === 'open' && r.players.length > 0, 60);
    };
    try {
      const first = await s.step('The first player drives, and is in the room', async () => {
        const r = await drive(s, line.url);
        if (!r) throw new StepFailed('Not in the room a minute after the drive began', await room(s));
        return { name: r.value.me };
      });
      if (!first.ok) return;
      await s.step(`Another car drives past without a jump of ${LIMITS.jumpFeet} feet`, async () => {
        const me = await own(s), speed = 10, name = 'Round-Driver';
        const at = { x: me.x + 40 * Math.sin(me.heading), z: me.z - 40 * Math.cos(me.heading) };
        const y = await s.eval(([x, z]) => window.__waterfront.surfaceProbe([[x, z]])[0][0], [at.x, at.z]);
        const driver = await startBot({ base: line.url, room: ROOM, ...at, y, radius: 25, speed, name });
        try {
          const there = await within(() => sees(s, name), whole, 30);
          if (!there) throw new StepFailed('The other car never came', { seen: await sees(s, name), room: await room(s) });
          await sleep(2000);
          // (the driver and the room run on the machine that draws the pictures: when it stood still for a moment, they did too, and the step
          // of that one picture says nothing about the line. Then the 15 seconds are looked at again, three times at most)
          const stood = [];
          for (;;) {
            await s.eval((who) => window.__pt.other.watch(who), name);
            await sleep(15000);
            const seen = await s.eval(() => window.__pt.other.end()), jump = worstJump(seen, speed);
            if (jump.pictures < 20) throw new StepFailed(`Only ${jump.pictures} pictures of the other car in 15 seconds`, { ...jump, stood });
            if (jump.feet <= LIMITS.jumpFeet) return { ...jump, seenAfter: there.seconds, stood };
            if (jump.tookSeconds < STOOD || stood.length === 2) throw new StepFailed(`The other car jumped ${jump.feet} feet`, { ...jump, stood });
            stood.push(jump);
          }
        } finally { driver.close(); }
      });
      const both = await s.step(`A second player comes in: each sees the other's car within ${LIMITS.seen} seconds, with the name above it`, async () => {
        const r = await drive(second, server.url);
        if (!r) throw new StepFailed('The second player is not in the room a minute after the drive began', await room(second));
        const a = await room(s), t0 = Date.now(), view = async () => [await sees(s, r.value.me), await sees(second, a.me)];
        const met = await within(view, ([x, y]) => whole(x) && whole(y), 30);
        if (!met) throw new StepFailed('The two players do not see each other after 30 seconds', { views: await view(), a: await room(s), b: await room(second), waited: Date.now() - t0 });
        if (met.seconds > LIMITS.seen) throw new StepFailed(`The two saw each other only after ${met.seconds} seconds`, met);
        return { names: [a.me, r.value.me], seconds: met.seconds, metres: Math.round(apart(await own(s), await own(second))) };
      });
      if (!both.ok) return;
      const [A] = both.result.names;
      await s.step('Side by side the two are put into one race, and each leaves it by the pause menu', async () => {
        const races = async () => [await mine(s), await mine(second)], on = await within(races, (r) => r.every((m) => m?.started), 120);
        if (!on) throw new StepFailed('No race began between the two', { races: await races(), near: await s.eval(() => globalThis.__fogMultiplayer.info().near) });
        const [a, b] = [await menuButton(s, true), await menuButton(second, true)];
        if (![a, b].every((r) => r.says === 'Leave race' && r.left)) throw new StepFailed(`The pause menu's button "${a.says}" and "${b.says}" did not leave the race`, { a, b });
        return { seconds: on.seconds };
      });
      // (whatever that step said: the next ones need two cars that no race holds. The two rest until they have been 400 feet apart)
      for (const p of [s, second]) await p.eval(() => { const mp = globalThis.__fogMultiplayer; if (mp.racing()) mp.quitRace(); });
      /** The first player drives for `seconds`: how far, how much of the game's time passed, and nothing on the screen in the way. */
      const drives = async (seconds) => {
        const a = await own(s);
        await s.goal({ kind: 'route', top: 12 });
        await sleep(seconds * 1000);
        const b = await own(s);
        await s.goal({ kind: 'brake' });
        return { metres: Math.round(apart(a, b)), share: +(((b.tick - a.tick) / 60) / ((b.at - a.at) / 1000)).toFixed(2), menuOpen: b.menuOpen };
      };
      /** The second player sees the first where the first really is. */
      const meetAgain = (seconds) => within(async () => { const [c, me] = [await sees(second, A), await own(s)]; return { c, off: c ? +apart(c, me).toFixed(1) : null }; }, ({ c, off }) => whole(c) && off < 15, seconds);
      const before = await s.step('The second player sees the first drive', async () => {
        const went = await drives(5), met = await meetAgain(5);
        if (went.metres < 10) throw new StepFailed(`The first player drove only ${went.metres} m`, went);
        if (!met) throw new StepFailed('The second player sees the first somewhere else', { car: await sees(second, A), own: await own(s) });
        return { ...went, metresOff: met.value.off };
      });
      for (const [what, title, seconds] of [['quiet', 'The first player\'s line goes quiet', 8], ['cut', 'The first player\'s line breaks', 12]]) {
        await s.step(`${title} for ${seconds} seconds: the game drives on, and the two meet again`, async () => {
          line[what]();
          let went;
          try { went = { ...await drives(seconds), says: (await room(s))?.link }; } finally { line.mend(); }
          const had = before.result?.share ?? 1;
          if (went.metres < 10 || went.menuOpen || went.share < had * .7) throw new StepFailed(`Without the line the car drove ${went.metres} m, at ${went.share} of the clock (${had} before)`, went);
          const met = await meetAgain(40);
          if (!met) {
            const a = await room(s), b = await room(second);
            throw new StepFailed(a?.code === ROOM ? 'The two did not meet again within 40 seconds after the line was back' : `After the line was back the first player is in room ${a?.code}, without the friend`, { a, b, car: await sees(second, A), own: await own(s) });
          }
          return { ...went, backAfter: met.seconds };
        });
      }
      await s.goal({ kind: 'brake' });
      await second.picture('the-other-player').catch(() => {});
    } finally {
      // (what the second page did wrong is this run's fault too)
      s.errors.push(...second.errors); s.pictures.push(...second.pictures);
      await second.close();
      await line.close();
      await server.close();
    }
  },
};
export const scenarios = [two, nearRace];
