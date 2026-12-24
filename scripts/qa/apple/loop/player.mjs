// The player that runs inside the page of the iPhone app (or any page of the game): it plays the ten-minute loop by
// touch with no developer tools attached. playerScript() joins its page files with the playthrough bot's.
import { readFileSync } from 'node:fs';
import { addonScript, pageScript } from '../../waterfront/playthrough/session.mjs';

const BOTS = new URL('../../waterfront/playthrough/', import.meta.url);
const file = (name, base = import.meta.url) => readFileSync(new URL(name, base), 'utf8');

/** One script for the page, to run before any script of the game. `query`: more address parameters. */
export function playerScript({ query = {}, skill = 'average', seed = 1 } = {}) {
  return [
    `(() => {\nif (window.__loopTest) return;\nconst LT_OPTIONS = ${JSON.stringify({ query, skill, seed })};`,
    file('./start.page.js'),
    pageScript(), // (the bot, in a closure of its own)
    addonScript(new URL('touch.page.js', BOTS)),
    'const pt = window.__pt;',
    file('touch-core.mjs', BOTS).replace(/^export /gm, ''),
    `{\n${file('./hands.page.js')}\n}`,
    `{\n${file('./loop.page.js')}\n}`,
    '})();', ''].join('\n');
}
