// Two players in one room (GitHub issue 520), with the game's own room server on this machine: nothing here reaches the hosted one.
// A scripted driver, whose speed is known, shows whether another player's car jumps on a line as uneven as one at home. Then a second
// real page of the game comes in: each sees the other's car with the name above it, and sees it drive. Then the first player's line
// goes quiet, and later breaks: the game drives on, and the two meet again when the line is back.
import net from 'node:net';
import { Session, StepFailed } from '../session.mjs';
import { startServer } from '../../../../../server/multiplayer/main.mjs';
import { startBot } from '../../../../../server/multiplayer/bot.mjs';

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

export const scenario = {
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
