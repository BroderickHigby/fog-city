// The waves of Robot night, measured in the running game (GitHub issues 461, 463, 464, 465 and 469): a player with a steady hand gets
// out, beats five waves on foot with the ray gun (another gun while it is empty), runs to a blue pack when his shots run low, and then only
// stands there. The page notes each picture of the fight (robots.page.js); what the tasks ask for is read from these notes.
import { StepFailed } from '../session.mjs';
import { RAY, betterGun, fetchPack, fight, gunLook, keyHands, loseTheFight, needsPack, wait } from './guns.mjs';

const FEET = 3.28084;
/** What the tasks ask for, in seconds, feet and robots. */
export const WANT = Object.freeze({ waves: 5, warning: 3, pause: [5, 10], feet: 60, announced: 2, packs: 3, fill: .5, hands: 1, words: 8 });

const [T, WAVE, PHASE, STARE, HEALTH, DOWN, BROKEN, NEAR, RUSH, SAYS, PACKS, SHOWS] = Array.from({ length: 12 }, (_, k) => k);
/** How many robots of the waves are beaten: people on the street who meet a shot blow up as robots too, but they are of no wave. */
const ofWaves = (look) => look[BROKEN] - (look[SHOWS] ?? 0);
const round = (v, n = 1) => (v === null || !Number.isFinite(v) ? null : +v.toFixed(n));

/**
 * The waves in the notes of robots.page.js: [{ wave, robots, warning, hit, pause, feet, announced, packs }, ...]. robots: how many of its robots
 * were beaten. warning: seconds from the moment they stand and stare to the first one that runs (0: one ran before any had stared; null: none
 * ran, he beat them all where they stood). hit: to the first hit on the player (0: before
 * they had stared at all). pause: from the last one beaten to the next number. feet: how near to him scrap came together. announced: how long the screen said its number. packs: the fewest within
 * 300 feet from five seconds after the first wave began on. What did not happen is null.
 */
export function wavesOf({ looks, seen }) {
  const out = [], start = looks.find((l) => l[PHASE] !== 'off')?.[T];
  let w = null, rested = null, last = null;
  for (const l of looks) {
    if (['change', 'fight'].includes(l[PHASE]) && l[WAVE] !== w?.wave) { // (its number comes first, while people near him change; then the fight)
      if (w) w.pause = rested === null ? null : l[T] - rested;
      out.push(w = { wave: l[WAVE], from: ofWaves(l), robots: null, stare: null, warning: null, hit: null, pause: null, announced: null, packs: null });
      rested = null;
    }
    if (!w) { last = l; continue; }
    if (l[PHASE] === 'fight') {
      if (w.stare === null && l[STARE] > 0) w.stare = l[T];
      if (w.warning === null && l[RUSH] > 1.5) w.warning = w.stare === null ? 0 : l[T] - w.stare;
    }
    if (l[PHASE] !== 'rest' && w.hit === null && last && l[HEALTH] < last[HEALTH]) w.hit = w.stare === null ? 0 : l[T] - w.stare;
    if (l[PHASE] === 'rest' && rested === null) { rested = l[T]; w.robots = ofWaves(l) - w.from; }
    if (l[PHASE] !== 'off' && l[T] > start + 5) w.packs = Math.min(w.packs ?? Infinity, l[PACKS]);
    if (l[SAYS]) { w.said ??= l[T]; w.announced = l[T] - w.said; }
    last = l;
  }
  return out.map(({ from, stare, said, ...w }) => {
    const near = seen.filter(([, , wave, , scrap]) => scrap && wave === w.wave).map(([, , , metres]) => metres);
    return { ...w, warning: round(w.warning), hit: round(w.hit), pause: round(w.pause), announced: round(w.announced), feet: near.length ? round(Math.min(...near) * FEET, 0) : null };
  });
}

const no = (list, words) => { if (list.length) throw new StepFailed(words(list), { list }); };

export const scenario = {
  id: 'guns-waves',
  title: 'Robot night on foot: five waves beaten one after the other, the warning, the pause, the packs, and the defeat of a player who only stands there',
  query: { view: 'ferry' }, page: ['pad', 'robots'].map((name) => new URL(`../${name}.page.js`, import.meta.url)), task: '#461', minutes: 40,
  async run(s) {
    const hand = keyHands(s), notes = { looks: [], seen: [] }, counts = []; // counts: how many robots are beaten and what the screen says, in the pause after each wave
    const take = async () => { const more = await s.eval(() => window.__pt.robots.take()); notes.looks.push(...more.looks); notes.seen.push(...more.seen); };
    const open = await s.step('Get out: the gun is in his hands within a second, and a short hint names its key', async () => {
      await s.boot({ view: 'ferry' });
      await hand.begin();
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await hand.rest(); await s.pass(1);
      await hand.door();
      const out = await wait(s, (v) => v.onFoot, 15, async () => {});
      if (!out) throw new StepFailed('Nobody got out', await gunLook(s));
      const held = await wait(s, (v) => v.low && v.hint, 4, async () => {}), v = held ?? await gunLook(s), seconds = +(v.t - out.t).toFixed(1);
      if (!held || seconds > WANT.hands) throw new StepFailed(held ? `The gun and its hint came after ${seconds} s` : `After 4 s ${v.low ? '' : 'no gun is in his hand, '}the hint says "${v.hint}"`, v);
      if (v.hint.split(/\s+/).length > WANT.words) throw new StepFailed(`The hint has more than ${WANT.words} words: "${v.hint}"`, v);
      return { seconds, hint: v.hint };
    }, { task: '#469' });
    if (!open.ok) return;

    await s.step(`Beat ${WANT.waves} waves on foot`, async () => {
      await s.eval(() => window.__pt.robots.begin());
      await hand.pull(RAY);
      const beaten = []; // (a player who stands still and only aims loses in the third or fourth wave: from the second one on he gets help when he needs it, and `helped` says how often)
      for (let n = 1; n <= WANT.waves; n++) {
        let helped = 0, changed = 0; const packs = []; // changed: how often he took another gun (with the ray gun alone its battery was empty in the second wave, and the fourth one was not beaten in 240 s). packs: the blue packs that he ran for
        const care = async (v, wave = n) => { if (wave > 1 && v.beaten === null && (v.health < 40 || v.near.filter((r) => r.metres < 3).length >= 3)) { await s.eval(() => window.__pt.robots.rescue(12)); helped++; } };
        const a = await gunLook(s), v = await fight(s, hand, async (v) => {
          await care(v);
          const other = !v.pause && betterGun(v);
          if (other) { await hand.pull(other); changed++; } else if (!v.pause && needsPack(v)) packs.push(await fetchPack(s, hand, { each: care }));
          return v.pause;
        }, 240), b = v ?? await gunLook(s);
        await take();
        beaten.push({ wave: n, robots: b.broken - a.broken, seconds: +(b.t - a.t).toFixed(1), health: b.health, ...(helped ? { helped } : {}), ...(changed ? { changed } : {}), ...(packs.length ? { packs } : {}) });
        if (!v?.gun || !v.pause) throw new StepFailed(v ? `The robots won in wave ${n}` : `Wave ${n} was not beaten in 240 s`, { beaten });
        counts.push({ wave: n, beaten: v.broken, shown: +(v.count?.match(/^\d+/)?.[0] ?? NaN), says: v.count });
        if (n === 1 || n === WANT.waves) await s.picture(`after-wave-${n}`);
        // (the next wave may come while he runs in the pause: it gets the help of its own number)
        if (n < WANT.waves && needsPack(v)) { packs.push(await fetchPack(s, hand, { each: (v) => care(v, n + 1) })); Object.assign(beaten.at(-1), { packs }, helped ? { helped } : {}); const full = await gunLook(s), other = betterGun(full); if (other) await hand.pull(other); }
        if (n < WANT.waves && !await wait(s, (v) => !v.pause, 15, async () => {})) throw new StepFailed(`No wave comes within 15 s after wave ${n}`, { beaten });
      }
      return { beaten };
    });
    await take();
    const waves = wavesOf(notes), done = waves.filter((w) => w.robots !== null);

    await s.step('Each wave has more robots than the one before it, and the screen counts every one of them', async () => {
      no(done.filter((w, k) => k > 0 && w.robots <= done[k - 1].robots), (list) => `Wave ${list[0].wave} has ${list[0].robots} robots, no more than the one before it`);
      no(counts.filter((c) => c.shown !== c.beaten), (list) => `After wave ${list[0].wave} ${list[0].beaten} robots are beaten, the screen says "${list[0].says}"`);
      if (done.length < 2) throw new StepFailed(`Only ${done.length} waves were beaten: nothing to compare`, { waves });
      return { robots: done.map((w) => w.robots), screen: counts.map((c) => c.says) };
    });
    await s.step('Between two waves there is a pause of 5 to 10 seconds, and no robot comes together nearer than 60 feet', async () => {
      no(done.filter((w) => w.pause !== null && (w.pause < WANT.pause[0] || w.pause > WANT.pause[1])), (list) => `The pause after wave ${list[0].wave} was ${list[0].pause} s`);
      no(waves.filter((w) => w.feet !== null && w.feet < WANT.feet), (list) => `In wave ${list[0].wave} a robot came together ${list[0].feet} feet from the player`);
      return { pauses: done.map((w) => w.pause), feet: waves.map((w) => w.feet), late: notes.seen.filter(([id, , , , scrap]) => !scrap && id >= 9200000 && id < 9300000).slice(0, 12) };
    });
    await s.step('Before each attack they stand and stare for 3 seconds, and nobody hits him before that', async () => {
      const ran = waves.filter((w) => w.warning !== null);
      no(ran.filter((w) => w.warning < WANT.warning), (list) => `In wave ${list[0].wave} the first robot ran ${list[0].warning ? list[0].warning + ' s after the warning began' : 'without a warning'}`);
      no(waves.filter((w) => w.hit !== null && w.hit < (w.warning ?? Infinity)), (list) => `In wave ${list[0].wave} he was hit ${list[0].hit} s after the warning began${list[0].warning === null ? ', and no robot had run' : ''}`);
      // (somebody who shoots well beats a small wave before one of its robots runs)
      if (ran.length < 2) throw new StepFailed(`Robots ran in ${ran.length} of ${waves.length} waves: nothing to measure`, { waves });
      return { warnings: waves.map((w) => w.warning), firstHits: waves.map((w) => w.hit) };
    }, { task: '#464' });
    await s.step('A new wave is announced for 2 seconds at most', async () => {
      no(waves.filter((w) => w.announced === null || w.announced > WANT.announced), (list) => (list[0].announced === null ? `Wave ${list[0].wave} was not announced` : `Wave ${list[0].wave} was announced for ${list[0].announced} s`));
      return { seconds: waves.map((w) => w.announced) };
    });
    await s.step('Three battery packs float within 300 feet, and a walk through one fills the gun', async () => {
      no(waves.filter((w) => w.packs !== null && w.packs < WANT.packs), (list) => `In wave ${list[0].wave} there were only ${list[0].packs} packs within 300 feet`);
      const a = await s.eval(() => {
        const w = window.__waterfront, i = w.info(), g = w.guns.info(), me = i.onFoot, pack = g.packs.map((p) => ({ ...p, metres: Math.hypot(p.x - me.x, p.z - me.z) })).sort((a, b) => a.metres - b.metres)[0];
        if (!pack) return null;
        const h = Math.atan2(pack.x - me.x, -(pack.z - me.z));
        w.guns.aim(h, 0); // (with a gun in his hands he walks where the sight points)
        return { charge: g.charge, packs: g.packs.length, pack, placed: w.placeWalker(pack.x - Math.sin(h) * 2.5, pack.z + Math.cos(h) * 2.5, h, true), t: i.simTick / 60 };
      });
      if (!a) throw new StepFailed('No pack is there', await gunLook(s));
      await s.page.keyboard.down('w');
      const left = () => s.eval((p) => { const w = window.__waterfront, g = w.guns.info(), me = w.info().onFoot; return { gone: !g.packs.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < .5), charge: g.charge, metres: Math.hypot(p.x - me.x, p.z - me.z) }; }, a.pack);
      let b = null, touched = null;
      const v = await wait(s, async (v) => { b = await left(); if (touched === null && b.metres < 1.2) touched = v.t; return b.gone; }, 4, async () => {});
      await s.page.keyboard.up('w');
      if (!v) throw new StepFailed('He walked through the pack, and it is still there', { a, b });
      if (b.charge < .99) throw new StepFailed(`The gun is ${Math.round(b.charge * 100)} percent full after the pack`, { a, b });
      return { before: Math.round(a.charge * 100), after: Math.round(b.charge * 100), seconds: touched === null ? 0 : +(v.t - touched).toFixed(1), packs: waves.map((w) => w.packs) };
    }, { task: '#465' });

    await s.step('Without a shot he is beaten, and three seconds later he stands beside his car, whole', async () => {
      if (!(await gunLook(s)).gun) await hand.pull(RAY);
      return loseTheFight(s);
    }, { task: '#463' });
    await s.eval(() => window.__pt.robots.end());
  },
};
