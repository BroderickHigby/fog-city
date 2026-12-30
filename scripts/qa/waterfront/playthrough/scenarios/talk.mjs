// People on the street answer a player on foot (waterfront/small-talk, issue 545). With the controller: walk up to somebody at the Ferry
// Building, read the line with the button, X for a word, X again to end it, and walk away in the middle of one. Then the same with the
// key E. Beside that the things that go wrong easily: X calls no rider while somebody stands there, the ray gun points at nobody, back in
// the car X calls the rider as it always did, and by Robot night, when X pulls the gun, no line promises a talk.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { tapKey } from './bindings.mjs';
import { INPUTS, dropFare } from './menus.mjs';
import { getOut } from './on-foot.mjs';
import { wait } from './pad-bindings.mjs';

/** Issue 545, test 5: an answer has at most so many words and is gone within so many seconds. */
const WORDS = 12, SECONDS = 6;

/** What is wrong with one answer: `text` over the person's head, `seconds` from the press until it was gone, `whole`: all of it on the screen. '' when nothing is. */
export function answerWrong({ text, seconds, whole = true }) {
  const n = (text ?? '').split(/\s+/).filter(Boolean).length;
  if (!n) return 'no words came';
  if (n > WORDS) return `${n} words, more than ${WORDS}`;
  if (!whole) return 'a part of the words is off the screen';
  return seconds > SECONDS ? `the words were gone after ${seconds} s, later than ${SECONDS}` : '';
}

const look = (s) => s.eval(() => window.__pt.talk.look());
const apart = (a, b) => (a && b ? +Math.hypot(a.x - b.x, a.z - b.z).toFixed(2) : null);

export const scenario = {
  id: 'talk', title: 'On foot at the Ferry Building: somebody stops for the player and answers, by the controller\'s X and by the key E, and nothing else happens at that press',
  query: { view: 'ferry' }, minutes: 25, task: '#545',
  page: ['on-foot', 'talk'].map((name) => new URL(`../${name}.page.js`, import.meta.url)),
  async run(s) {
    const met = [];
    /** Walks up to somebody until they stand and the line is there. `line`: what it must say. */
    const meet = async (line, fresh = true) => {
      await s.goal({ kind: 'meet', not: fresh ? met : [] });
      const v = await wait(s, look, (v) => v.target !== null && v.held === v.target && v.offers === 'talk' && Boolean(v.line), 120);
      if (!v) throw new StepFailed('Nobody stopped for the player in 120 s', { v: await look(s) });
      met.push(v.target);
      if (!line.test(v.line)) throw new StepFailed(`Beside a person the line says "${v.line}"`, { v });
      return v;
    };
    /** One press for a word: the answer, how long it stood there, and what else the press did. */
    const word = async (press, picture = null) => {
      const a = await look(s);
      await press();
      const b = await wait(s, look, (v) => v.talks > a.talks && Boolean(v.bubble), 2);
      if (!b) throw new StepFailed('No answer over the person\'s head in 2 s', { before: a, after: await look(s) });
      const file = picture ? await s.picture(picture) : null;
      const end = await wait(s, look, (v) => !v.bubble, 9);
      const detail = { text: b.bubble, kind: b.kind, seconds: +((end?.t ?? Infinity) - a.t).toFixed(1), whole: b.whole, feet: b.person?.feet ?? null, gun: b.gun, fare: (end ?? b).fare, ...(file ? { file } : {}) };
      const wrong = answerWrong(detail);
      if (wrong) throw new StepFailed(`The answer "${b.bubble}": ${wrong}`, detail);
      if (b.gun) throw new StepFailed('The ray gun is in the player\'s hands while somebody talks to them', detail);
      if (['pickup', 'drop'].includes(detail.fare)) throw new StepFailed(`The press for a word called a rider too ("${detail.fare}")`, detail);
      return detail;
    };
    const X = () => s.tap(HAND.fare, 8);

    const open = await s.step('Open the game at the Ferry Building and get out', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.eval(() => window.__pt.padOn(true));
      await s.goal({ kind: 'brake' }); await s.pass(2);
      await dropFare(s, INPUTS.pad);
      const out = await getOut(s);
      const v1 = await wait(s, look, (v) => v.gun, 4) ?? await look(s);
      if (!v1.there) throw new StepFailed('This game has nobody to talk to (__waterfront.talk)');
      return { ...out, gunInHand: v1.gun };
    });
    if (!open.ok) return;

    await s.step('Walk up to somebody: they stop and stand, and the line says "X · Talk"', async () => {
      // (somebody who walks by nearer to the player takes the turn, and the first goes on: then the two seconds begin again)
      for (let n = 1; ; n++) {
        const v = await meet(/^X · Talk/, false);
        const gone = await wait(s, look, (w) => w.target !== v.target || w.held !== v.target, 2), w = gone ?? await look(s);
        const moved = apart(v.person, w.person), detail = { line: v.line, kind: v.kind, feet: v.person?.feet ?? null, moved, tries: n };
        if (gone && gone.target !== null && gone.target !== v.target && n < 6) continue;
        if (gone) throw new StepFailed('The person did not wait for the player for 2 s', { ...detail, v, w });
        if (!(moved < .4)) throw new StepFailed(`The person who waits has gone ${moved} m on in 2 s`, { ...detail, v, w });
        return detail;
      }
    });
    await s.step('X: a short answer over their head, gone within 6 s, and no rider is called', async () => {
      if ((await look(s)).offers !== 'talk') await meet(/^X · Talk/, false);
      return word(X, 'talk-answer');
    });
    await s.step('X, and X again: the second press ends the answer at once, and somebody else can be asked', async () => {
      const v = await meet(/^X · Talk/);
      await X();
      const b = await wait(s, look, (v) => Boolean(v.bubble), 2);
      if (!b) throw new StepFailed('No answer in 2 s', { v: await look(s) });
      await X();
      const end = await wait(s, look, (v) => !v.bubble && v.says === null, .6);
      const after = await look(s), detail = { first: b.bubble, kind: v.kind, talks: after.talks - v.talks, fare: after.fare };
      if (!end) throw new StepFailed('The second X did not end the answer', { ...detail, after });
      if (after.talks !== v.talks + 1 || ['pickup', 'drop'].includes(after.fare)) throw new StepFailed('The second X did something else too', detail);
      return detail;
    });
    await s.step('Walk away in the middle of an answer: it ends, and the player is free', async () => {
      await meet(/^X · Talk/);
      await X();
      const b = await wait(s, look, (v) => Boolean(v.bubble), 2);
      if (!b) throw new StepFailed('No answer in 2 s', { v: await look(s) });
      // (away from the person, 14 m on)
      const { onFoot: p, person: q } = b, d = Math.hypot(p.x - q.x, p.z - q.z) || 1, to = [p.x + (p.x - q.x) / d * 14, p.z + (p.z - q.z) / d * 14];
      await s.goal({ kind: 'foot-path', points: [to], run: true, within: 1.5 });
      const end = await wait(s, look, (v) => !v.bubble, 6);
      await s.pass(1.5);
      const v = await look(s), detail = { text: b.bubble, seconds: end && +(end.t - b.t).toFixed(1), metres: apart(p, v.onFoot) };
      await s.goal({ kind: 'idle' });
      if (!end) throw new StepFailed('The answer still stands there after 6 s of walking away', detail);
      if (!(detail.metres > 3)) throw new StepFailed(`The player walked only ${detail.metres} m away in ${+(v.t - b.t).toFixed(1)} s`, detail);
      return detail;
    });
    await s.step('The same with the keyboard: the line says "E · Talk", and E gives the answer', async () => {
      await meet(/^X · Talk/);
      await s.goal({ kind: 'idle' });
      await s.eval(() => window.__pt.padOn(false)); // (the page has no controller: the game names the keys then)
      try {
        const v = await wait(s, look, (v) => /^E · Talk/.test(v.line ?? ''), 4);
        if (!v) throw new StepFailed(`Without a controller the line says "${(await look(s)).line}"`, { v: await look(s) });
        return { line: v.line, ...await word(() => tapKey(s, 'e')) };
      } finally { await s.eval(() => window.__pt.padOn(true)); }
    });
    await s.step('Back in the car nobody talks, and X calls a rider as before', async () => {
      await s.goal({ kind: 'idle' });
      // (up on the D-pad puts the player back at the wheel, like the key R)
      for (let n = 0; n < 4 && (await s.view()).onFoot; n++) { await s.quiet('moved', 8); await s.tap(HAND.route, 8); await s.pass(3); }
      await s.until('the player back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 5 });
      await s.goal({ kind: 'brake' }); await s.pass(2); await s.goal({ kind: 'idle' });
      const a = await look(s);
      if (a.offers || a.bubble) throw new StepFailed('Somebody can be talked to from the car', { a });
      await X();
      const b = await wait(s, look, (v) => ['pickup', 'drop'].includes(v.fare), 3);
      const detail = { talks: (await look(s)).talks - a.talks, fare: b?.fare ?? null };
      await s.quiet('fare-ended-unpaid', 10); // (the player calls the ride off: no pay is right)
      await dropFare(s, INPUTS.pad);
      if (!b || detail.talks) throw new StepFailed(b ? 'X in the car also talked to somebody' : 'X in the car called no rider', detail);
      return detail;
    });
    // (last: from here on robots come)
    await s.step('Robot night falls while somebody stands there: the line offers no word any more, because X pulls the gun now', async () => {
      await getOut(s);
      const v = await meet(/^X · Talk/, false);
      await s.goal({ kind: 'idle' });
      if (!await s.eval(() => window.__waterfront.guns?.night?.() ?? false)) throw new StepFailed('Robot night did not begin');
      const none = await wait(s, look, (w) => w.offers !== 'talk' && !/Talk/.test(w.line ?? ''), 1.5), a = none ?? await look(s);
      if (!none) throw new StepFailed(`By Robot night the line still says "${a.line}"`, { v, a });
      await X();
      const b = await wait(s, look, (w) => Boolean(w.pulled), 2), c = b ?? await look(s), detail = { before: v.line, line: a.line, gun: c.pulled, talks: c.talks - a.talks };
      if (!b || detail.talks) throw new StepFailed(b ? 'X pulled the gun and talked to somebody too' : 'X by Robot night pulled no gun', detail);
      return detail;
    });
  },
};
