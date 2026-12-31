// One story from the first race to the last, and the voices that tell it while the player drives (GitHub issue 573).
// `story-voices`: ten minutes of free driving. The game keeps a log of the lines that it speaks (globalThis.__fogStory.info().said, in
// game time); this play judges how many there are and when they come. Whether a line is funny is not for a robot.
// `story-chapters` (controller) and `keys-story-chapters`: the whole story by the one button that is offered each time. How a chapter is
// won is not their business (scripts/qa/waterfront/missions/ drives them): the first is left twice, the second lost twice, the others end
// as won, and the last race is driven against Dax at his full pace, with the rocket. The page is loaded again on the way.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';

/** The game's own lines, and its chapters. A game without them has no such play. */
const game = await import('../../../../../waterfront/story/voice-lines.mjs').catch(() => null);
const tale = await import('../../../../../waterfront/story/story.mjs').catch(() => null);
/** What the issue asks for: minutes of driving, lines in them, seconds without a voice at most, seconds of quiet between two story lines at least, speakers, words in a line. */
export const WANT = Object.freeze({ minutes: 10, lines: 9, without: 80, quiet: 25, speakers: 4, words: 20 });

const round = (v) => (v === null || !Number.isFinite(v) ? null : +v.toFixed(1));
const wordsOf = (text) => text.split(/\s+/).filter(Boolean).length;

/** What has voices of its own, or none on purpose (Robot night), and is no free drive: the clock of the ten minutes stands still in it. */
const NOT_FREE = /^(Robot night|mission|a race|challenge)/;
/** The seconds of free driving from `from` to `t`, of what held(s) noted ([{ from, to, why }]). */
export const freeSeconds = (held, from, t) => t - from - held.filter((h) => NOT_FREE.test(h.why)).reduce((sum, h) => sum + Math.max(0, Math.min(h.to + .25, t) - Math.max(h.from, from)), 0);

/**
 * The lines that began from `from` to `to` (seconds of game time), of [{ t, id, speaker, text, seconds }, ...], and the other voices of
 * the game (`held`: a passer-by, Bay FM): how many voices there were (`story`: lines of the story), the longest time without one (the
 * stretch before the first and after the last one included), the shortest quiet between two story lines (below 0: two at once), who
 * spoke, what was said twice, and the longest line. All in seconds of free driving.
 */
export function voicesOf(said, from, to, held = []) {
  const free = (t) => freeSeconds(held, from, t), all = said.filter((l) => l.t >= from && l.t <= to).sort((a, b) => a.t - b.t), twice = [], ids = new Set();
  let quiet = null, end = null;
  for (const l of all) {
    if (end !== null) quiet = Math.min(quiet ?? Infinity, l.t - end);
    end = Math.max(end ?? 0, l.t + (l.seconds ?? 0));
    if (ids.has(l.id)) twice.push(l.id);
    ids.add(l.id);
  }
  const others = held.filter((h) => h.why.startsWith('a voice (') && h.from >= from && h.from <= to && !all.some((l) => h.why === `a voice (${l.id})`));
  let without = 0, last = 0;
  for (const [a, b] of [...all.map((l) => [l.t, l.t + (l.seconds ?? 0)]), ...others.map((h) => [h.from, h.to])].sort((a, b) => a[0] - b[0])) { without = Math.max(without, free(a) - last); last = Math.max(last, free(b)); }
  without = Math.max(without, free(to) - last);
  return { lines: all.length + others.length, story: all.length, without: round(without), quiet: round(quiet), speakers: [...new Set(all.map((l) => l.speaker))].sort(), twice, longest: Math.max(0, ...all.map((l) => wordsOf(l.text))) };
}

/** What is wrong with the voices of a ten-minute drive, in words; an empty list when nothing is. `rider`: somebody was on the back seat for a minute. */
export function voiceFaults(v, { rider = true } = {}) {
  const bad = [], speakers = WANT.speakers - (rider ? 0 : 1);
  if (v.lines < WANT.lines) bad.push(`${v.lines} spoken lines in ${WANT.minutes} minutes, not ${WANT.lines}`);
  if (v.without > WANT.without) bad.push(`${v.without} s without a voice`);
  if (v.quiet !== null && v.quiet < 0) bad.push('two voices at once');
  else if (v.quiet !== null && v.quiet < WANT.quiet) bad.push(`only ${v.quiet} s of quiet between two lines`);
  if (v.twice.length) bad.push(`said twice: ${v.twice.join(', ')}`);
  if (v.speakers.length < speakers) bad.push(`only ${v.speakers.length} speakers: ${v.speakers.join(', ')}`);
  if (v.longest > WANT.words) bad.push(`a line of ${v.longest} words`);
  return bad;
}

/** The one who speaks the lines in the game is a page of recordings. Where it is not there yet, a stand-in is on the air for six seconds a line. */
const standIn = (s) => s.eval(() => {
  if (globalThis.__fogStoryVoices) return false;
  const now = () => window.__waterfront.info().simTick / 60;
  let until = -1;
  globalThis.__fogStoryVoices = { say: () => { until = now() + 6; return true; }, has: () => true, speaking: () => now() < until };
  return true;
});
const said = (s) => s.eval(() => globalThis.__fogStory?.info?.().said?.map(({ t, id, speaker, text, seconds }) => ({ t, id, speaker, text, seconds })) ?? null);
/**
 * What keeps the story from speaking, noted by the game itself: before each line (four times a second of the game) it asks the player of
 * the recordings whether anybody speaks. held(s) gives [{ from, to, why }] in seconds of game time: another voice, a mission, a race, or
 * a line that the player of the recordings did not take. (The game can put its own player in later: that one is listened to as well.)
 */
const listen = (s) => s.eval(() => {
  const held = globalThis.__ptHeld = [];
  const note = (why) => { const t = window.__waterfront.info().simTick / 60, last = held.at(-1); if (last?.why === why) last.to = t; else held.push({ from: t, to: t, why }); };
  const heard = (air) => air && { ...air, speaking: () => {
    const on = air.speaking(), g = globalThis.__fogLoops.state(), m = globalThis.__fogMissions, voices = window.__waterfront.info();
    note(on ? `a voice (${voices.storyVoices?.id ?? (voices.radio?.speaking ? 'Bay FM' : 'the street or a game')})` : g.mission ? `mission ${m?.live?.()} (${m?.phase?.()})` : g.racing ? 'a race' : g.run ? `challenge ${g.run.id}` : g.menu ? 'the menu' : g.map ? 'the city map' : !g.driving ? 'not at the wheel'
      : !['day', undefined].includes(window.__waterfront.guns?.info?.()?.night?.phase) ? 'Robot night' : 'nothing');
    return on;
  }, say: (id, o) => { const ok = air.say(id, o); if (!ok) note(`${id} was not taken`); return ok; } };
  let now = heard(globalThis.__fogStoryVoices);
  Object.defineProperty(globalThis, '__fogStoryVoices', { configurable: true, get: () => now, set: (air) => { now = heard(air); } });
});
const held = (s) => s.eval(() => globalThis.__ptHeld ?? []);

const voices = {
  id: 'story-voices', task: '#573',
  title: 'The voices of the story: ten minutes of free driving, and every spoken line with its time',
  query: { view: 'ferry' }, minutes: 40,
  async run(s) {
    const open = await s.step('Free drive: the game keeps a log of its lines', async () => {
      await s.boot({ view: 'ferry' });
      if (!(await s.click('#drive', { must: false }))) { await s.click('.mc-more-btn'); await s.click('#drive'); }
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      for (let n = 0; n < 60 && !await s.eval(() => Boolean(globalThis.__fogLoops?.module?.('voices'))); n++) await s.pass(.5);
      if (await said(s) === null) throw new StepFailed('The game has no log of its lines (globalThis.__fogStory.info().said)');
      const stand = await standIn(s);
      await listen(s);
      return { standIn: stand };
    });
    if (!open.ok) return;
    await s.step(`Drive for ${WANT.minutes} minutes: a voice about once a minute, never two at once`, async () => {
      await s.goal({ kind: 'route' });
      const from = (await s.view()).t, ten = WANT.minutes * 60;
      let notes = [], free = 0, riding = 0, seen = from;
      // (a car that is slow in a mission's ring begins that mission, or Robot night: he leaves the mission, and drives such a stretch on top)
      let left = 0;
      while (free < ten && s.last.t - from < 2 * ten) {
        const until = s.last.t + Math.min(15, ten - free + .5);
        await s.until('ten minutes of driving', (v) => { if (v.fare.phase === 'drop') riding += v.t - seen; seen = v.t; return v.t > until; }, { sim: 60, wall: 400 });
        if ((await tell(s))?.live) { left++; await HANDS.pad.leave(s); await wait(s, (v) => v.live === null, 4); await s.goal({ kind: 'route' }); }
        notes = await held(s);
        free = freeSeconds(notes, from, s.last.t);
      }
      const all = await said(s), found = voicesOf(all, from, s.last.t, notes), list = all.map((l) => `${round(l.t - from)} s, ${l.speaker}: ${l.text}`), bad = voiceFaults(found, { rider: riding > 60 });
      const why = notes.filter((h) => h.why !== 'nothing').map((h) => `${round(h.from - from)} to ${round(h.to - from)} s: ${h.why}`);
      if (bad.length) throw new StepFailed(bad.join('; '), { ...found, left, why, list });
      return { ...found, left, why, list };
    });
  },
};

// ---------------------------------------------------------------- the chapters
/** What the issue asks for: seconds until a button names the next chapter, words in the line that says why, words on the screen with it. */
export const TOLD = Object.freeze({ seconds: 5, why: 8, screen: 12 });
/** So long a player reads an offer over the street before they press its button (s). */
const READS = 1;
/** What the start card may not do, in words: `why` is its line, `texts` all that stands on the screen with it ([{ where, text, count }]). */
export function cardFaults({ why, texts }) {
  const bad = [], all = texts.reduce((n, t) => n + t.count, 0);
  if (!why) bad.push('no line says why');
  else if (wordsOf(why) > TOLD.why) bad.push(`a line of ${wordsOf(why)} words: "${why}"`);
  if (all > TOLD.screen) bad.push(`${all} words on the screen (${texts.map((t) => `${t.where}: ${t.text}`).join(' | ')})`);
  return bad;
}
/** The chapter that the robots play (story/robot-night.mjs): no start card, it gets dark where the player is. */
export const NIGHT = 'robot-night';
/** How each chapter of `open` (ids, the last race left out) ends in this play: left twice, lost twice, then won. In Robot night the robots win twice: three minutes of it are guns-waves.mjs' business. */
export const endings = (open) => open.map((id, n) => {
  const end = id === NIGHT ? 'beaten' : n === 0 ? 'left' : n === 1 ? 'lost' : 'won';
  return { id, end, times: end === 'won' ? 1 : tale?.TRIES ?? 2 };
});

/** The hands: how they take what is offered (on the left of the screen, under the map, on a card), and how they leave a chapter. */
const HANDS = {
  pad: { door: (s) => s.tap(HAND.door, 8), ahead: (s, on) => s.goal(on ? { kind: 'pad', axes: [0, -1, 0, 0] } : { kind: 'idle' }), offer: (s) => s.tap(HAND.fare, 8), line: (s) => s.tap(HAND.chapter, 8), card: (s) => s.tap(HAND.choose, 8), leave: (s) => s.goal({ kind: 'pad', axes: [0, 0, 0, 0], buttons: { [HAND.fare]: 1 } }) }, // (held)
  keys: { door: (s) => s.key('f'), ahead: (s, on) => s.page.keyboard[on ? 'down' : 'up']('w'), offer: (s) => s.key('y'), line: (s) => s.key('y'), card: (s) => s.key('Enter'), leave: (s) => s.key('x') },
};

/** What the player sees of the story now, and what the game knows of it (null: the missions are not here yet). */
const tell = (s) => s.eval(() => {
  const m = globalThis.__fogMissions, i = window.__waterfront.info();
  if (!m?.story) return null;
  const up = (n) => (n?.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ? n.innerText.replace(/\s+/g, ' ').trim() : null), by = (q) => up(document.querySelector(q));
  return { t: i.simTick / 60, live: m.live(), phase: m.phase(), next: m.nextChapter(), over: m.story.over(), played: m.story.played(), race: i.race.phase, vehicle: i.vehicle ?? null, onFoot: Boolean(i.onFoot),
    line: by('#sticky-next'), offer: by('#mission-offer'), why: by('#mission-card small'), card: by('#mission-result button.main'), result: by('#mission-result'), end: by('div#story-end'), endCard: by('div#story-end button.main') }; // (its <style> has the same id)
});
/** tell() until `done`, at most `seconds` of the game; null when the time is over. */
async function wait(s, done, seconds) {
  for (let from = null; ;) {
    const v = await tell(s);
    from ??= v?.t ?? null;
    if (v && done(v)) return v;
    if (v && v.t - from > seconds) return null;
    await s.pass(.25);
  }
}
/** read(s) until `done`, at most `seconds` of the game; null when the time is over. */
async function until(s, read, done, seconds) {
  for (const end = (await s.view()).t + seconds; ;) {
    const v = await read(s);
    if (done(v)) return v;
    if ((await s.view()).t > end) return null;
    await s.pass(.25);
  }
}
/** The robot night now: { phase: day, dusk, night or dawn, ... }. */
const night = (s) => s.eval(() => window.__waterfront.guns?.info?.()?.night ?? null);
/** End the chapter that is on as won or lost, as its own rules would. */
const settle = (s, won) => s.eval((won) => {
  const me = globalThis.__fogMissions.test.run.on();
  if (!me) return false;
  Object.assign(me, { out: { won, title: won ? 'Done!' : 'Not this time', stars: won ? 2 : 0, cents: won ? 20000 : 0, lines: [] }, phase: 'over', left: .4 });
  return true;
}, won);

/**
 * In the fight he gets out, and comes back on foot from 30 m away to the car, which stands in the ring of the chapter before: the night goes
 * on (that ring began its mission again, and so ended the night). No robot beats him on the way: the fight is guns-waves.mjs' business.
 */
async function backToTheCar(s, hands) {
  const foot = (v) => v.onFoot && { x: v.onFoot.x, z: v.onFoot.z }, fights = (n) => n?.phase === 'night';
  await hands.door(s);
  if (!await until(s, (s) => s.view(), (v) => foot(v), 8)) throw new StepFailed('The door does not open at Robot night', { night: await night(s) });
  await s.pass(.6);
  const ring = await s.eval(() => {
    // (behind the car, in the middle of the street. With a gun in his hands he walks where the sight points)
    const w = window.__waterfront, c = w.info().car, fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
    w.placeWalker(c.x - fx * 30 + fz * 1.9, c.z - fz * 30 - fx * 1.9, c.heading, true); w.guns.aim(c.heading, 0); w.guns.hurt(-5000);
    return globalThis.__fogMissions.list().flatMap((m) => m.spots.map((p) => ({ id: m.id, metres: Math.round(Math.hypot(p.x - c.x, p.z - c.z)) }))).sort((a, b) => a.metres - b.metres)[0];
  });
  // (read in the page itself: the robot's own look can be 0.4 s old, and a man who runs is past a car in less. At its rear end he is there)
  const by = () => s.eval(() => { const { onFoot: p, car: c } = window.__waterfront.info(); return p ? { metres: Math.hypot(p.x - c.x, p.z - c.z), along: (p.x - c.x) * Math.sin(c.heading) - (p.z - c.z) * Math.cos(c.heading) } : { metres: 0, along: 0 }; });
  await s.pass(.3); await hands.ahead(s, true);
  const near = await until(s, by, (b) => b.metres < 2.6 || b.along > -3, 12);
  await hands.ahead(s, false); await s.pass(1.2);
  const v = await tell(s), n = await night(s);
  if (v.live) throw new StepFailed(`Back at the car in the ring of the chapter before, "${v.live}" begins, and the night is over`, { ring, night: n });
  if (!near) throw new StepFailed('30 m from the car he did not come back to it in 12 s', { ring, night: n, onFoot: (await s.view()).onFoot });
  if (!fights(n)) throw new StepFailed('Back at the car in the ring of the chapter before, the night is over', { ring, night: n });
  await s.picture('back-at-the-car');
  await hands.door(s); await s.pass(1.5);
  const seat = await tell(s), still = await night(s);
  if (seat.live) throw new StepFailed(`Back in the seat, "${seat.live}" begins, and the night is over`, { ring, night: still });
  return { ring, seated: !seat.onFoot, night: still?.phase ?? null };
}

function chapterPlay(hand) {
  const hands = HANDS[hand], query = { view: 'ferry' };
  /** The button that the player has now for `name`, by the hands' own ways: { how, text } or null. */
  const button = (v, name) => {
    for (const how of ['card', 'offer', 'line']) if (hands[how] && v[how]?.includes(name)) return { how, text: v[how] };
    return null;
  };
  /** Press the one button that names the chapter `id`, and wait for its start card. */
  async function take(s, id, name, seconds, look) {
    const v = await wait(s, (v) => button(v, name), seconds);
    if (!v) {
      const now = await tell(s);
      throw new StepFailed(`${seconds} s, and no button names "${name}" for ${hand === 'pad' ? 'a controller' : 'the keys'}`, { line: now.line, offer: now.offer, card: now.card, next: now.next, onFoot: now.onFoot, race: now.race });
    }
    const b = button(v, name), after = look ? round(v.t - look.t) : null;
    // (a line that has just come up over the street: a press in its first 0.7 s was meant for a rider and calls one, missions/starts.mjs. A player reads it first)
    if (b.how === 'offer') await s.pass(READS);
    await s.quiet('moved', 60); // (a picture covers the way there)
    await hands[b.how](s);
    return { ...b, after };
  }
  return {
    id: hand === 'pad' ? 'story-chapters' : 'keys-story-chapters', task: '#573',
    title: `The story from its first chapter to its end ${hand === 'pad' ? 'with a controller' : 'by keyboard'}: only the one button that is offered each time`,
    query, minutes: 50, page: [new URL('../words.page.js', import.meta.url), new URL('./races.page.js', import.meta.url), new URL('../pad.page.js', import.meta.url)],
    async run(s) {
      const names = Object.fromEntries((await s.step('Free drive: one line under the map names the first chapter', async () => {
        // (PT_CHAPTER=last-race begins there: every chapter before it counts as won)
        const from = tale.CHAPTERS.findIndex((c) => c.id === process.env.PT_CHAPTER);
        const won = Object.fromEntries(tale.CHAPTERS.slice(0, Math.max(0, from)).map((c) => [c.id, true]));
        await s.boot(query, from > 0 ? { storage: { 'fogcity.story.v1': JSON.stringify({ tries: {}, won }) } } : {});
        if (!(await s.click('#drive', { must: false }))) { await s.click('.mc-more-btn'); await s.click('#drive'); }
        await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        if (hand === 'keys') await s.eval(() => window.__pt.padOn(false));
        await s.goal({ kind: 'idle' });
        const v = await wait(s, (v) => v.line || v.offer, 40);
        if (!v) throw new StepFailed('Nothing names a chapter 40 s after the start', { v: await tell(s) });
        if (v.line && wordsOf(v.line) > TOLD.why) throw new StepFailed(`The line under the map has ${wordsOf(v.line)} words: "${v.line}"`, v);
        const list = await s.eval(() => globalThis.__fogMissions.list().map((m) => ({ id: m.id, name: m.name, open: m.open })));
        await s.picture('first-line');
        return { line: v.line, offer: v.offer, first: v.next, list };
      })).result?.list?.filter((m) => m.open).map((m) => [m.id, m.name]) ?? []);
      const all = tale.CHAPTERS.map((c) => c.id).filter((id) => names[id] && id !== tale.LAST), first = Math.max(0, tale.CHAPTERS.findIndex((c) => c.id === process.env.PT_CHAPTER));
      const open = all.filter((id) => tale.CHAPTERS.findIndex((c) => c.id === id) >= first);
      if (!all.length) return;

      let look = null; // (since when the player looks for the next button)
      const wordy = []; // (a start card with too many words: the story is played on, and the step at its end says so)
      for (const [n, { id, end, times }] of endings(open).entries()) {
        const step = await s.step(`Chapter ${n + 1}, "${names[id]}": ${end === 'won' ? 'won' : `${end} ${times === 2 ? 'twice' : 'once'}`}, and the story goes on`, async () => {
          const seen = [];
          let walked = null;
          if (id === NIGHT) {
            for (let k = 0; k < times; k++) {
              // (offered again once it is light, and after what the night itself says)
              const pressed = await take(s, id, names[id], k === 0 ? TOLD.seconds : 40, k === 0 ? look : null);
              if (!await until(s, night, (v) => v?.phase === 'dusk' || v?.phase === 'night', 20)) throw new StepFailed(`"${pressed.text}" did not begin a robot night in 20 s`, { pressed, night: await night(s), v: await tell(s) });
              if (k === 0) await s.picture(`${id}-dusk`);
              if (!await until(s, night, (v) => v?.phase === 'night', 15)) throw new StepFailed('It gets dark, and no robots come', { night: await night(s) });
              await s.pass(2);
              walked ??= await backToTheCar(s, hands);
              await s.eval(() => window.__waterfront.guns.hurt(9999));
              if (!await until(s, night, (v) => v?.phase === 'dawn' || v?.phase === 'day', 15)) throw new StepFailed('The robots have won, and the night goes on', { night: await night(s) });
              // (beaten on foot he stands beside his car: the story goes on from the seat)
              if ((await tell(s)).onFoot) { await s.pass(3); await hands.door(s); if (!await wait(s, (v) => !v.onFoot, 8)) throw new StepFailed('Beaten beside his car, he cannot get in', await tell(s)); }
              look = await tell(s);
              seen.push({ button: `${pressed.how}: ${pressed.text}`, after: pressed.after });
            }
            const now = await wait(s, (v) => v.next !== null && v.next !== id, 20) ?? await tell(s);
            if (!now.played.includes(id)) throw new StepFailed(`"${names[id]}" does not count as played`, { seen, played: now.played });
            if (now.next !== (open[n + 1] ?? tale.LAST)) throw new StepFailed(`After "${names[id]}" comes ${now.next}, not ${open[n + 1] ?? tale.LAST}`, { seen, now });
            look = now;
            return { seen, walked, next: now.next };
          }
          for (let k = 0; k < times; k++) {
            // (a lost chapter offers itself again: its own button says "Retry")
            const b = k > 0 && end === 'lost' ? { how: 'card', text: (await tell(s)).card, after: null } : null;
            if (b) { if (!b.text) throw new StepFailed('A lost chapter has no button', await tell(s)); await s.quiet('moved', 60); await hands.card(s); }
            const pressed = b ?? await take(s, id, names[id], n === 0 && k === 0 ? 40 : TOLD.seconds, look);
            const card = await wait(s, (v) => v.live === id && v.phase === 'card' && v.why !== null, 60);
            if (!card) throw new StepFailed(`"${pressed.text}" did not start "${names[id]}" in a minute`, { pressed, v: await tell(s) });
            await s.pass(.5);
            const texts = await s.eval(() => window.__pt.wordsNow()), faults = cardFaults({ why: card.why, texts });
            if (k === 0) await s.picture(`${id}-card`);
            if (faults.length && k === 0) wordy.push(`${names[id]}: ${faults.join('; ')}`);
            if (!await wait(s, (v) => v.phase === 'live' || v.live !== id, 30)) throw new StepFailed('The chapter does not begin', await tell(s));
            await s.pass(1.5);
            if (end === 'left') {
              await hands.leave(s);
              const gone = await wait(s, (v) => v.live === null, 4);
              await s.goal({ kind: 'idle' });
              if (!gone) throw new StepFailed(`${hand === 'pad' ? 'X, held for four seconds,' : 'The key X'} does not leave the chapter`, await tell(s));
            } else {
              if (!await settle(s, end === 'won')) throw new StepFailed('No chapter was on', await tell(s));
              if (!await wait(s, (v) => v.phase === 'result' && v.card, 10)) throw new StepFailed('No card tells how it went', await tell(s));
              await s.pass(.8);
            }
            look = await tell(s);
            seen.push({ button: `${pressed.how}: ${pressed.text}`, after: pressed.after, why: card.why, words: texts.reduce((n, t) => n + t.count, 0), then: look.card ?? look.offer ?? look.line });
          }
          const now = await tell(s), want = open[n + 1] ?? tale.LAST;
          if (!now.played.includes(id)) throw new StepFailed(`"${names[id]}" does not count as played`, { seen, played: now.played });
          if (now.next !== want) throw new StepFailed(`After "${names[id]}" comes ${now.next}, not ${want}`, { seen, now });
          return { seen, next: now.next };
        });
        if (!step.ok) return;
        if (n === 1) {
          const kept = await s.step('The page is loaded again: the story goes on where it was', async () => {
            const before = await tell(s);
            await s.reload(query);
            if (!(await s.click('#drive', { must: false }))) { await s.click('.mc-more-btn'); await s.click('#drive'); }
            await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
            if (hand === 'keys') await s.eval(() => window.__pt.padOn(false));
            await s.goal({ kind: 'idle' });
            const v = await wait(s, (v) => v.line || v.offer, 40);
            if (!v) throw new StepFailed('Nothing names a chapter 40 s after the start', { v: await tell(s) });
            if (v.next !== before.next) throw new StepFailed(`The story was at ${before.next} and is at ${v.next}`, { before, v });
            look = null;
            return { next: v.next, line: v.line, offer: v.offer };
          });
          if (!kept.ok) return;
        }
      }

      if (open.length) await s.step('The start cards say why in one short line, with few words on the screen', () => {
        if (wordy.length) throw new StepFailed(wordy.join(' / '));
        return { cards: open.length };
      });
      const raced = await s.step('The last race: Dax alone against the player, to the line', async () => {
        const name = (await s.eval((id) => globalThis.__fogMissions.list().find((m) => m.id === id)?.name ?? null, tale.LAST));
        const pressed = await take(s, tale.LAST, name, TOLD.seconds, look);
        await s.until('the grid', (v) => ['grid', 'countdown'].includes(v.race.phase), { sim: 40, wall: 240 });
        // (the beginner's robot fires too, as the game tells every player at Go: a direct hit takes Dax out of the race. Without one only the
        // best drivers beat him, for here he drives as fast as against any player)
        await s.eval(() => { window.__pt.bot.skill.rockets = true; });
        await s.goal({ kind: 'race', launch: true });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 60 });
        const { cars, rematch } = await s.eval(() => { const r = window.__waterfront.info().race; return { cars: r.field.rows.map((c) => c.name), rematch: r.rematch }; });
        if (cars.length !== 2 || rematch?.rival !== 'dax') throw new StepFailed(`${cars.length} cars are in the last race: ${cars.join(', ')}`, { rematch });
        const end = await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase), { sim: 420, progress: (v) => v.race.s, stall: 90 });
        await s.goal({ kind: 'idle' });
        if (end.race.winner !== 'player') throw new StepFailed(`The robot lost against Dax after ${end.race.rockets ?? 0} rockets`, { race: { winner: end.race.winner, how: end.race.how, rockets: end.race.rockets } });
        return { pressed, cars, seconds: round(end.race.seconds) };
      });
      if (!raced.ok) return;
      await s.step('The end: one card, and its button gives the player his car', async () => {
        const v = await wait(s, (v) => v.end !== null, 12);
        if (!v) throw new StepFailed('No card tells the end of the story 12 s after the race', await tell(s));
        await s.pass(.8); await s.picture('the-end');
        await hands.card(s);
        // (his is the pink Riptide; the player's own car is a Spider too, "foschia-spider")
        const car = await wait(s, (v) => v.end === null && v.vehicle === 'riptide-spider', 20), now = await tell(s);
        if (!car) throw new StepFailed(`The button on the last card did not put the player into his car: he sits in ${JSON.stringify(now.vehicle)}`, now);
        await s.pass(1.5); await s.picture('his-car');
        // (the last race ends at its own ring, and his car is put down beside the player's: that ring once began the race again)
        for (const from = now.t; ;) {
          const v = await tell(s);
          if (v.race !== 'idle' || v.live) throw new StepFailed(`${round(v.t - from)} s after the last card something begins by itself: ${v.live ?? 'a race'}`, v);
          if (v.t - from > 8) break;
          await s.pass(.5);
        }
        const list = await s.eval(() => globalThis.__fogMissions.list().filter((m) => !m.open).map((m) => m.id));
        if (!now.over || list.length) throw new StepFailed(`After the end the story is ${now.over ? 'over' : 'not over'}, and closed are: ${list.join(', ') || 'none'}`, now);
        return { card: v.end, vehicle: now.vehicle };
      });
      await s.step('The menu offers the story from its beginning', async () => {
        await s.key('Escape'); await s.until('the menu', (v) => v.menuOpen, { sim: 3, wall: 30 }); // (it holds the game's clock)
        const text = await s.eval(() => { const n = document.getElementById('menu-story'); return n?.checkVisibility() ? n.textContent : null; });
        if (!/again/i.test(text ?? '')) throw new StepFailed(`The menu says "${text}"`);
        await s.click('#menu-story');
        const v = await wait(s, (v) => v.live === all[0], 60);
        if (!v) throw new StepFailed('The story did not begin again', await tell(s));
        return { text, chapter: v.live };
      });
    },
  };
}

export const scenarios = [...(game ? [voices] : []), ...(tale ? [chapterPlay('pad'), chapterPlay('keys')] : [])];
