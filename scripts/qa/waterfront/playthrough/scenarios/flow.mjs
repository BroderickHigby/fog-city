// What the screen tells a new player in the first ten minutes. The keyboard robot plays the first visit (keys.mjs: the opening race, the
// $1,000, the pickup, Fort Point, the next fare), and words.page.js notes every text that comes and goes. The list goes into the run's
// file, and the step names what a player cannot follow: too many words at one time, and texts that go before they can be read.
import { golden } from './keys.mjs';
import { StepFailed } from '../session.mjs';

const WORDS = new URL('../words.page.js', import.meta.url);
/** A calm reader reads about four words a second, and needs a moment to find them. */
const READ = (count) => .5 + count / 4;

/** The most words on the screen at one time, and the texts that went too early: from the lines of pt.words(). */
export function readable(lines, end = Math.max(0, ...lines.map((l) => l.gone ?? l.at))) {
  const times = [...new Set(lines.map((l) => l.at))], stands = (l, t) => l.at <= t && (l.gone ?? end + 1) > t;
  let most = { words: 0, at: 0, texts: [] };
  for (const t of times) {
    const now = lines.filter((l) => stands(l, t)), words = now.reduce((n, l) => n + l.count, 0);
    if (words > most.words) most = { words, at: t, texts: now.map((l) => l.where + ': ' + l.text) };
  }
  const short = lines.filter((l) => l.gone !== null && l.count > 1 && l.gone - l.at < READ(l.count)).map((l) => ({ at: l.at, seconds: +(l.gone - l.at).toFixed(1), needs: +READ(l.count).toFixed(1), text: l.where + ': ' + l.text }));
  return { most, short };
}

export const scenario = {
  ...golden,
  id: 'flow-first-visit', task: '#411',
  title: 'What the screen tells a new player in the first ten minutes: every text with its time, the most words at once, and texts that go too early',
  page: [golden.page, WORDS],
  async run(s, o) {
    await golden.run(s, o);
    await s.step('Every text on the screen, with its time', async () => {
      const { lines, error } = await s.eval(() => window.__pt.words());
      if (error) throw new StepFailed('The list of the texts stopped: ' + error);
      const { most, short } = readable(lines);
      return { texts: lines.length, most, short: short.length, tooShort: short.slice(0, 20), lines };
    });
  },
};
