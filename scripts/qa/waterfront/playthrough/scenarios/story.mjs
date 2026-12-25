// One story from the first race to the last, and the voices that tell it while the player drives (GitHub issue 573).
// `story-voices`: ten minutes of free driving. The game keeps a log of the lines that it speaks (globalThis.__fogStory.info().said, in
// game time); this play judges how many there are and when they come. Whether a line is funny is not for a robot.
import { StepFailed } from '../session.mjs';

/** The game's own lines. A game without them has no such play. */
const game = await import('../../../../../waterfront/story/voice-lines.mjs').catch(() => null);
/** What the issue asks for: minutes of driving, lines in them, seconds without a voice at most, seconds of quiet between two story lines at least, speakers, words in a line. */
export const WANT = Object.freeze({ minutes: 10, lines: 9, without: 80, quiet: 25, speakers: 4, words: 20 });

const round = (v) => (v === null || !Number.isFinite(v) ? null : +v.toFixed(1));
const wordsOf = (text) => text.split(/\s+/).filter(Boolean).length;

/**
 * The lines that began from `from` to `to` (seconds of game time), of [{ t, id, speaker, text, seconds }, ...]: how many, the longest time
 * without a voice (the stretch before the first and after the last one included), the shortest quiet between two of them (below 0: two at
 * once), who spoke, what was said twice, and the longest line.
 */
export function voicesOf(said, from, to) {
  const all = said.filter((l) => l.t >= from && l.t <= to).sort((a, b) => a.t - b.t), twice = [], ids = new Set();
  let without = 0, quiet = null, end = from;
  for (const [n, l] of all.entries()) {
    without = Math.max(without, l.t - end);
    if (n > 0) quiet = Math.min(quiet ?? Infinity, l.t - end);
    end = Math.max(end, l.t + (l.seconds ?? 0));
    if (ids.has(l.id)) twice.push(l.id);
    ids.add(l.id);
  }
  without = Math.max(without, to - end);
  return { lines: all.length, without: round(without), quiet: round(quiet), speakers: [...new Set(all.map((l) => l.speaker))].sort(), twice, longest: Math.max(0, ...all.map((l) => wordsOf(l.text))) };
}

/** What is wrong with the voices of a ten-minute drive, in words; an empty list when nothing is. */
export function voiceFaults(v) {
  const bad = [];
  if (v.lines < WANT.lines) bad.push(`${v.lines} spoken lines in ${WANT.minutes} minutes, not ${WANT.lines}`);
  if (v.without > WANT.without) bad.push(`${v.without} s without a voice`);
  if (v.quiet !== null && v.quiet < 0) bad.push('two voices at once');
  else if (v.quiet !== null && v.quiet < WANT.quiet) bad.push(`only ${v.quiet} s of quiet between two lines`);
  if (v.twice.length) bad.push(`said twice: ${v.twice.join(', ')}`);
  if (v.speakers.length < WANT.speakers) bad.push(`only ${v.speakers.length} speakers: ${v.speakers.join(', ')}`);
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
      return { standIn: await standIn(s) };
    });
    if (!open.ok) return;
    await s.step(`Drive for ${WANT.minutes} minutes: a voice about once a minute, never two at once`, async () => {
      await s.goal({ kind: 'route' });
      const from = (await s.view()).t;
      await s.until('ten minutes of driving', (v) => v.t - from > WANT.minutes * 60, { sim: WANT.minutes * 60 + 60, wall: 2100 });
      const all = await said(s), found = voicesOf(all, from, s.last.t), list = all.map((l) => `${round(l.t - from)} s, ${l.speaker}: ${l.text}`), bad = voiceFaults(found);
      if (bad.length) throw new StepFailed(bad.join('; '), { ...found, list });
      return { ...found, list };
    });
  },
};

export const scenarios = game ? [voices] : [];
